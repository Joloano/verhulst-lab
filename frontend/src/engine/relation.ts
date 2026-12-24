/**
 * Uma igualdade com integrais ou em forma implícita, vista ao longo das soluções.
 *
 * Se `ln(P/(K-P)) = rt + C` vale para uma solução, os dois lados variam juntos: derivados em relação
 * a t, dão o mesmo. A integral some ao derivar, e a constante também. Assim, um passo é conferido
 * sem resolver a equação e sem saber o valor de C.
 */
import type { StepTerm } from "../api/math";
import type { FieldBounds } from "./directionField";
import { compileExpression, type RhsFunction } from "./evaluator";

export interface Names {
  independent: string;
  dependent: string;
  rate: string;
}

export type Constants = Readonly<Record<string, number>>;

/** Um ponto por onde passa uma solução, com as derivadas dela ali. */
export interface Point {
  t: number;
  y: number;
  /** A outra grandeza: y', na segunda ordem, ou a segunda função de um sistema. */
  v: number;
  /** Quanto y e v variam por unidade de t. */
  dy: number;
  dv: number;
}

/** Tamanho do passo das derivadas numéricas em cada direção. */
export type Steps = Readonly<Record<"t" | "y" | "v", number>>;
export const stepsIn = ({ tMin, tMax, yMin, yMax }: FieldBounds, vSpan = 10): Steps => ({
  t: 1e-4 * (tMax - tMin),
  y: 1e-4 * (yMax - yMin),
  v: 1e-4 * vSpan,
});

/** O que se mediu nos dois lados, em um ponto. */
export interface Gap {
  left: number;
  right: number;
  /** Soma dos tamanhos das parcelas. Em `P e^{kt} = C` elas se cancelam, e só o zero não diz nada. */
  size: number;
  /** Quanto disso pode ser só arredondamento da derivada numérica. */
  noise: number;
}

/** Os dois lados, com um valor para cada constante. */
export interface Measure {
  /** Quanto cada lado varia por unidade de t; se há o operador d/dt, quanto cada um vale. */
  change: (point: Point) => Gap;
  /** Quanto cada lado vale. Uma integral não tem valor próprio: ela dá o que está dentro. */
  value: (point: Point) => Gap;
}

export interface Equality {
  /** Letras além das variáveis, em ordem de aparição. */
  parameters: readonly string[];
  bind: (constants: Constants) => Measure;
}

interface Part {
  value: number;
  noise: number;
}

/** Erro relativo das contas, com folga. */
const ROUNDING = 1e-14;

/** Derivada numérica em zero. */
const slope = (g: (step: number) => number, h: number) =>
  (8 * (g(h) - g(-h)) - (g(2 * h) - g(-2 * h))) / (12 * h);

export function equalityOf(
  left: readonly StepTerm[],
  right: readonly StepTerm[],
  { independent, dependent, rate }: Names,
  h: Steps,
): Equality {
  const sides = [left, right].map((side) =>
    side.map(({ kind, expression, variable }) => ({
      kind,
      along: variable === dependent ? ("y" as const) : variable === rate ? ("v" as const) : null,
      compiled: compileExpression(expression, independent, dependent, rate),
    })),
  );
  const isDerived = sides.some((side) => side.some(({ kind }) => kind === "derivative"));

  const derive = (factor: number, step: number, move: (step: number) => number): Part[] =>
    factor === 0
      ? []
      : [
          {
            value: factor * slope(move, step),
            noise: Math.abs((factor * move(0) * ROUNDING) / step),
          },
        ];
  /** Variação de `g` por unidade de t, ao longo de uma solução que passa pelo ponto. */
  const variation = (g: RhsFunction, { t, y, v, dy, dv }: Point) => [
    ...derive(1, h.t, (d) => g(t + d, y, v)),
    ...derive(dy, h.y, (d) => g(t, y + d, v)),
    ...derive(dv, h.v, (d) => g(t, y, v + d)),
  ];

  type Bound = { kind: StepTerm["kind"]; along: "y" | "v" | null; g: RhsFunction };
  const inside = ({ g }: Bound, { t, y, v }: Point) => g(t, y, v);
  const exactly = (value: number): Part[] => [{ value, noise: Math.abs(value) * ROUNDING }];
  function valueOf(term: Bound, point: Point): Part[] {
    if (term.kind !== "derivative") return exactly(inside(term, point));
    const { t, y, v } = point;
    if (term.along === "y") return derive(1, h.y, (d) => term.g(t, y + d, v));
    if (term.along === "v") return derive(1, h.v, (d) => term.g(t, y, v + d));
    return variation(term.g, point);
  }
  function changeOf(term: Bound, point: Point): Part[] {
    if (isDerived) return valueOf(term, point);
    if (term.kind === "value") return variation(term.g, point);
    // A integral varia como o que está dentro dela.
    const pace = term.along === "y" ? point.dy : term.along === "v" ? point.dv : 1;
    return exactly(inside(term, point) * pace);
  }

  return {
    parameters: [...new Set(sides.flat().flatMap(({ compiled }) => compiled.parameters))],
    bind(constants) {
      const bound = sides.map((side) =>
        side.map(({ kind, along, compiled }) => ({ kind, along, g: compiled.bind(constants) })),
      );
      const measured = (parts: (term: Bound, point: Point) => Part[]) => (point: Point) => {
        const [one = [], two = []] = bound.map((side) =>
          side.flatMap((term) => parts(term, point)),
        );
        const all = [...one, ...two];
        const sum = (of: Part[], read: (part: Part) => number) =>
          of.reduce((total, part) => total + read(part), 0);
        return {
          left: sum(one, ({ value }) => value),
          right: sum(two, ({ value }) => value),
          size: sum(all, ({ value }) => Math.abs(value)),
          noise: sum(all, ({ noise }) => noise),
        };
      };
      return { change: measured(changeOf), value: measured(valueOf) };
    },
  };
}

/** Fração dos pontos que precisa concordar; perto de um polo a derivada numérica falha. */
const AGREEMENT = 0.95;

export const differs = ({ left, right, size, noise }: Gap, tolerance: number) =>
  !(Math.abs(left - right) <= tolerance * size + noise);

/** Se a igualdade vale em quase todos os pontos; `null` se nenhum deles diz nada. */
export function agreementOf(gaps: readonly Gap[], tolerance: number): boolean | null {
  const seen = gaps.filter(
    ({ left, right, size, noise }) => Number.isFinite(left - right) && size > noise,
  );
  if (seen.length === 0) return null;
  return seen.filter((gap) => differs(gap, tolerance)).length <= seen.length * (1 - AGREEMENT);
}

const DECADES = Array.from({ length: 25 }, (_, i) => 10 ** (-6 + i / 2));
const GUESSES = [...DECADES.map((x) => -x).reverse(), 0, ...DECADES];

/** Valor de `c` que anula `gap`; `NaN` se não for encontrado. */
export function solveConstant(gap: (c: number) => number): number {
  const [a, b, c] = [gap(0), gap(1), gap(2)];
  // Quase sempre a constante soma ou multiplica, e a conta é uma divisão.
  const isLinear = Math.abs(c - 2 * b + a) <= 1e-9 * (Math.abs(a) + Math.abs(b) + Math.abs(c));
  if (isLinear && a !== b) return a / (a - b);
  let last: { x: number; value: number } | null = null;
  for (const x of GUESSES) {
    const value = gap(x);
    if (value === 0) return x;
    if (last && last.value * value < 0) {
      let [low, high] = [last.x, x];
      for (let turn = 0; turn < 60; turn += 1) {
        const middle = (low + high) / 2;
        if (gap(middle) * last.value > 0) low = middle;
        else high = middle;
      }
      return (low + high) / 2;
    }
    last = Number.isFinite(value) ? { x, value } : null;
  }
  return NaN;
}
