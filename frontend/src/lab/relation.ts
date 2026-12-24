/** Confere uma igualdade com integrais, diferenciais ou em forma implícita contra o modelo. */
import { type ParsedEquation, rateName, type Relation, type StepTerm } from "../api/math";
import type { FieldBounds } from "../engine/directionField";
import { compileExpression, type RhsFunction } from "../engine/evaluator";
import { integrateRk4 } from "../engine/integrators";
import { constantSolutions } from "../engine/phase";
import {
  agreementOf,
  type Constants,
  differs,
  type Equality,
  equalityOf,
  type Gap,
  type Measure,
  type Names,
  type Point,
  solveConstant,
  type Steps,
  stepsIn,
} from "../engine/relation";
import { motionByRk4 } from "../engine/secondOrder";
import { pairByRk4, planeEquilibria } from "../engine/system";
import { compare, type Model, roundingOf, type Sample, sampleRate } from "../engine/verify";
import { formatList, formatNumber } from "../format";
import { EXACT, ROUNDED, unsupported, type Verdict, verdict } from "./verdict";

/** Diferença que só pode ser da derivada numérica. */
const NOISE = 1e-6;
/** Diferença entre duas variações que já é um erro. */
const TOLERANCE = 1e-4;
const PATH_STEPS = 2_000;
const PATH_POINTS = 100;
/** Valor de teste das letras sem valor; o resultado não pode depender dele. */
const TRIAL = 0.7;

/** O caminho da solução: os instantes e as duas grandezas, se houver. */
interface Path {
  t: number[];
  y: number[];
  v?: number[];
}

export interface Setting {
  /** Em `rate`, a outra grandeza: a derivada, ou a segunda função de um sistema. */
  names: Names;
  /** Como mostrar a outra grandeza; vazio na primeira ordem, que não tem uma. */
  other: string;
  /** O modelo de primeira ordem, com os valores dos controles. */
  f: RhsFunction;
  model: Model;
  /** Quanto cada grandeza varia, segundo o modelo. */
  flow: (t: number, y: number, v: number) => readonly [number, number];
  solve: (dt: number) => Path;
  /** O que o modelo dá para x' e y', nas contas de um sistema. */
  rates: Readonly<Record<string, string>>;
  /** Letras com valor: os controles e as condições iniciais. */
  known: Constants;
  start: readonly [number, number];
  tMax: number;
  bounds: FieldBounds;
  /** Faixa da segunda grandeza. */
  span: readonly [number, number];
}

export interface Conditions {
  values: Constants;
  y0: number;
  v0?: number;
  tMax: number;
}

export function settingOf(
  equation: ParsedEquation,
  known: Constants,
  { values, y0, v0 = 0, tMax }: Conditions,
  bounds: FieldBounds,
  /** Faixa da segunda função, em um sistema. */
  span: readonly [number, number] = [-5, 5],
): Setting {
  const { dependent_var: dependent, independent_var: independent, second } = equation;
  const { rhs_expression: expression } = equation;
  const names = { dependent, independent, rate: second?.dependent_var ?? rateName(equation) };
  const compile = (source: string) =>
    compileExpression(source, independent, dependent, names.rate).bind(values);
  const f = compile(expression);
  const common = {
    names,
    f,
    model: { expression, values, ...names },
    known,
    start: [y0, v0],
    tMax,
    bounds,
    span,
  } as const;
  if (second) {
    const g = compile(second.rhs_expression);
    return {
      ...common,
      other: second.dependent_var,
      flow: (t, y, v) => [f(t, y, v), g(t, y, v)],
      solve: (dt) => pairByRk4({ f, g, start: [y0, v0], dt, tMax }),
      rates: {
        [`${dependent}_dot`]: expression,
        [`${second.dependent_var}_dot`]: second.rhs_expression,
      },
    };
  }
  if (equation.equation_type === "ODE_2ND") {
    return {
      ...common,
      other: `${dependent}'`,
      flow: (t, y, v) => [v, f(t, y, v)],
      solve: (dt) => motionByRk4({ f, y0, v0, dt, tMax }),
      rates: {},
    };
  }
  return {
    ...common,
    other: "",
    flow: (t, y) => [f(t, y), 0],
    solve: (dt) => integrateRk4({ f, y0, dt, tMax }),
    rates: {},
  };
}

/** Um ponto e como as grandezas variam nele, se a solução passar por ali. */
function pointAt({ flow, other }: Setting, t: number, y: number, v: number): Point {
  const [dy, dv] = flow(t, y, v);
  // Na primeira ordem, a outra letra que pode aparecer na conta é a própria derivada.
  return { t, y, v: other ? v : dy, dy, dv };
}

const isSystem = ({ rates }: Setting) => Object.keys(rates).length > 0;

/** Letras do modelo que variam, na ordem em que se leem: x, y e t em um sistema. */
const varyingOf = (setting: Setting) => {
  const { dependent, independent, rate } = setting.names;
  return isSystem(setting) ? [dependent, rate, independent] : [dependent, independent];
};

/** Pontos espalhados pelo gráfico. */
const gridOf = (setting: Setting): Point[] =>
  sampleRate(() => 0, setting.bounds).map(({ t, y, v }) => {
    const [low, high] = setting.span;
    return pointAt(setting, t, y, low + ((v + 5.5) / 11) * (high - low));
  });

/** Sem variar nada além do que se pede: para contas que não seguem uma solução. */
const still = (t: number, y = 0, v = 0): Point => ({ t, y, v, dy: 0, dv: 0 });

/** Passos das derivadas numéricas, na escala do gráfico. */
const stepsOf = ({ bounds, span }: Setting): Steps => stepsIn(bounds, span[1] - span[0]);

type Terms = readonly StepTerm[];

/** Uma igualdade e o que falta saber sobre ela. */
interface Pair {
  terms: Terms;
  equality: Equality;
  /** Só valores, sem integral nem derivada. */
  isPlain: boolean;
  /** Letras sem valor, como a constante de integração. */
  free: readonly string[];
  /** Só uma variável aparece, então não há solução a seguir: é uma conta de álgebra. */
  isAlgebra: boolean;
  /** Se havia x' ou y', de um sistema, no lugar das quais já está o que o modelo dá. */
  usesModel: boolean;
}

const mentions = (terms: Terms, name: string) =>
  terms.some(({ expression }) => new RegExp(`\\b${name}\\b`).test(expression));

/** A letra que está sozinha em um lado, como em `C = ln 9`. */
const nameIn = ([term, ...others]: Terms) =>
  term?.kind === "value" && others.length === 0 && /^[A-Za-z]\w*$/.test(term.expression)
    ? term.expression
    : null;

const withTrials = (free: readonly string[], known: Constants, trial = TRIAL): Constants => ({
  ...known,
  ...Object.fromEntries(free.map((name, i) => [name, trial + i / 10])),
});

export function checkRelation(relation: Relation, setting: Setting): Verdict {
  const { names, known, rates } = setting;
  // Em um sistema, dy/dx é a razão entre o que o modelo dá para y' e para x'.
  const withRates = (terms: Terms) =>
    terms.map((term) => ({
      ...term,
      expression: term.expression.replace(/\b\w_dot\b/g, (name) =>
        rates[name] === undefined ? name : `(${rates[name]})`,
      ),
    }));
  const [left, right] = [withRates(relation.left), withRates(relation.right)];
  const { dependent: y, independent: t, rate } = names;
  const usesModel = Object.keys(rates).some((name) =>
    mentions([...relation.left, ...relation.right], name),
  );
  const found = checkSides(left, right, setting, usesModel);
  const alone = nameIn(left);
  const isDefinition =
    alone !== null && ![y, t, rate].includes(alone) && !Object.hasOwn(known, alone);
  const isNumber = ![y, t, rate].some((name) => mentions(right, name));
  return isDefinition && !isNumber && found.status !== "correct"
    ? unsupported(
        `Aqui você define ${alone}, que não aparece na equação do modelo. Depois de usar essa letra, volte para ${formatList(varyingOf(setting))} para conferir.`,
      )
    : found;
}

function checkSides(left: Terms, right: Terms, setting: Setting, usesModel: boolean): Verdict {
  const { names, known, other } = setting;
  const { dependent: y, independent: t, rate } = names;
  const varying = varyingOf(setting);
  const terms = [...left, ...right].filter(
    ({ kind, expression }) => kind !== "value" || Number(expression) !== 0,
  );
  const kinds = new Set(terms.map(({ kind }) => kind));
  const variables = new Set(terms.flatMap(({ variable }) => variable ?? []));
  const [only] = variables;

  if (kinds.has("differential") && kinds.size > 1) {
    const present = varying.find((name) => variables.has(name)) ?? y;
    const missing = varying.find((name) => name !== present) ?? t;
    return verdict(
      "wrong",
      `Falta um d${missing}`,
      `Uma parcela tem d${present}, e outra não tem diferencial nenhum. Ao separar, multiplique tudo por d${missing}.`,
    );
  }
  if (kinds.has("derivative") && kinds.has("integral")) {
    return unsupported("Deixe a derivada e a integral em passos separados.");
  }
  const isOneVariable = ![t, y, rate].some((name) => name !== only && mentions(terms, name));
  if (kinds.has("integral") && only && variables.size === 1 && isOneVariable) {
    return checkIntegral(left, right, only, setting);
  }
  const stranger = [...variables].find((name) => !varying.includes(name));
  if (stranger) {
    return unsupported(
      `Depois de uma substituição, volte para ${formatList(varying)} para conferir: ${stranger} não aparece na equação do modelo.`,
    );
  }

  const equality = equalityOf(left, right, names, stepsOf(setting));
  const free = equality.parameters.filter((name) => !Object.hasOwn(known, name));
  if (variables.size === 0 && ![t, y, rate].some((name) => mentions(terms, name))) {
    return checkNumbers(left, right, equality, free, setting);
  }
  const isPlain = terms.every(({ kind }) => kind === "value");
  const [variable = y, ...others] = [t, y, rate].filter((name) => mentions(terms, name));
  const isAlgebra = isPlain && others.length === 0;
  const pair = { terms, equality, isPlain, free, isAlgebra, usesModel };
  if (pair.isAlgebra && free.length === 0) {
    const isBalanced = mentions(left, variable) && mentions(right, variable);
    return checkAlgebra(equality, variable, isBalanced, setting);
  }
  return other ? checkPlane(pair, setting) : checkCurve(pair, setting);
}

// ----------------------------------------------------------------- integrais em uma só variável

/** `∫ g(u) du = G(u) + C`, ou por partes: nada além de u varia, então basta derivar em u. */
function checkIntegral(left: Terms, right: Terms, u: string, setting: Setting): Verdict {
  const { names, known, bounds, span } = setting;
  const constants = Object.fromEntries(Object.entries(known).filter(([name]) => name !== u));
  const ranges =
    u === names.independent
      ? [[bounds.tMin, bounds.tMax]]
      : u === names.dependent
        ? [[bounds.yMin, bounds.yMax]]
        : u === names.rate
          ? [span]
          : [
              [-4, -0.2],
              [0.2, 4],
            ];
  const points = 60;
  let free: string[] = [];
  const gaps = ranges.flatMap(([from = 0, to = 1]) => {
    const alone = { independent: u, dependent: "#", rate: "#'" };
    const steps = stepsIn({ tMin: from, tMax: to, yMin: 0, yMax: 1 });
    const equality = equalityOf(left, right, alone, steps);
    free = equality.parameters.filter((name) => !Object.hasOwn(constants, name));
    return [TRIAL, 1.9].flatMap((trial) => {
      const { change } = equality.bind(withTrials(free, constants, trial));
      return Array.from({ length: points }, (_, i) => {
        const at = from + ((i + 0.5) * (to - from)) / points;
        return { at, ...change(still(at)) };
      });
    });
  });
  const isExact = agreementOf(gaps, TOLERANCE);
  if (isExact === null) {
    return unsupported(`Os dois lados não têm valor para os mesmos valores de ${u}.`);
  }
  const isPrimitive = left.length === 1 && right.every(({ kind }) => kind === "value");
  if (isExact || agreementOf(gaps, ROUNDED)) {
    const hasConstant = left.length + right.length > 2 || free.length > 0;
    return verdict(
      "correct",
      `${isPrimitive ? "Primitiva correta" : "Os dois lados são iguais"}${isExact ? "" : ", a menos de arredondamento"}`,
      `${isPrimitive ? `Derivando o resultado em relação a ${u}, volta o que estava dentro da integral.` : `Derivados em relação a ${u}, os dois lados dão o mesmo.`}` +
        (isPrimitive && !hasConstant
          ? " Lembre da constante de integração, aqui ou em um dos próximos passos."
          : ""),
    );
  }
  const failing = gaps.filter((gap) => Number.isFinite(gap.size) && differs(gap, TOLERANCE));
  const miss = failing[failing.length >> 1];
  const [a, b] = [formatNumber(miss?.left ?? NaN), formatNumber(miss?.right ?? NaN)];
  const where = `Em ${u} = ${formatNumber(miss?.at ?? NaN)}`;
  return isPrimitive
    ? verdict(
        "wrong",
        "A primitiva não confere",
        `${where}, a derivada do seu resultado é ${b}, e dentro da integral há ${a}.`,
      )
    : verdict(
        "wrong",
        "Os dois lados não são iguais",
        `${where}, a derivada do lado esquerdo é ${a}, e a do direito, ${b}.`,
      );
}

// ----------------------------------------------------------------------------- só números

function checkNumbers(
  left: Terms,
  right: Terms,
  equality: Equality,
  free: readonly string[],
  { names, known }: Setting,
): Verdict {
  const alone = nameIn(left) ?? nameIn(right);
  if (free.length > 0) {
    return unsupported(
      alone && free.includes(alone)
        ? `${alone} não aparece na equação do modelo. O valor dela é conferido quando você a usa na solução.`
        : `Esta conta não tem ${names.dependent} nem ${names.independent}, e ${formatList(free)} não ${free.length > 1 ? "têm" : "tem"} valor conhecido.`,
    );
  }
  const { left: a, right: b } = equality.bind(known).value(still(0));
  if (Math.abs(a - b) <= ROUNDED * Math.max(Math.abs(a), Math.abs(b))) {
    return verdict(
      "correct",
      "Os dois lados dão o mesmo valor",
      `Cada um vale ${formatNumber(a)}, para os valores atuais.`,
    );
  }
  if (alone) {
    const [now, found] = nameIn(left) ? [a, b] : [b, a];
    return verdict(
      "partial",
      `No gráfico, ${alone} tem outro valor`,
      `Pela conta, ${alone} vale ${formatNumber(found)}, e no controle está ${formatNumber(now)}. Ajuste o controle para comparar.`,
    );
  }
  return verdict(
    "wrong",
    "Os dois lados dão valores diferentes",
    `O esquerdo vale ${formatNumber(a)}, e o direito, ${formatNumber(b)}, para os valores atuais.`,
  );
}

// ------------------------------------------------------------------------------- álgebra

/** Com uma variável só, ou a igualdade vale sempre, ou é uma equação, como a dos equilíbrios. */
function checkAlgebra(
  equality: Equality,
  variable: string,
  isBalanced: boolean,
  setting: Setting,
): Verdict {
  const { names, known, f, bounds, other } = setting;
  const { dependent: y, independent: t } = names;
  const { value } = equality.bind(known);
  const name = variable === names.rate ? other || `${y}'` : variable;
  const gaps = gridOf(setting)
    .map((point) => ({
      at: variable === t ? point.t : variable === y ? point.y : point.v,
      ...value(point),
    }))
    .filter(({ size }) => Number.isFinite(size));
  if (gaps.length === 0) return nowhere;
  const isExact = agreementOf(gaps, EXACT) !== false;
  if (isExact || agreementOf(gaps, ROUNDED)) {
    return verdict(
      "correct",
      `Os dois lados são iguais${isExact ? "" : ", a menos de arredondamento"}`,
      `A igualdade vale para qualquer ${name}.`,
    );
  }
  const largest = gaps.reduce((top, { size }) => Math.max(top, size), 0);
  const rest = isSystem(setting)
    ? restingPoints(setting).map(({ x, y }) => [x, y] as const)
    : constantSolutions((time, height) => f(time, height, 0), bounds.yMin, bounds.yMax).map(
        (height) => [height] as const,
      );
  const held = rest.filter(([height, second = 0]) => {
    const { left, right } = value(still(0, height, second));
    return Math.abs(left - right) <= EXACT * largest;
  });
  // Com uma função só, a conta precisa dar todos os equilíbrios. Em um sistema, ela dá um fator.
  const isWhole = isSystem(setting)
    ? variable !== t
    : variable === y && held.length === rest.length;
  if (isWhole && held.length > 0) {
    return verdict(
      "correct",
      "Equação dos equilíbrios",
      isSystem(setting)
        ? `Vale em (${y}, ${other}) = ${listPoints(held)}, onde nada muda.`
        : `Vale para ${y} = ${formatList(held.map(([height]) => formatNumber(height)))}, onde ${y} não muda com ${t}.`,
    );
  }
  if (!isBalanced) {
    return unsupported(
      `Esta é uma equação para ${name}, e não uma igualdade que vale o tempo todo. Contas assim não são conferidas.`,
    );
  }
  const failing = gaps.filter((gap) => differs(gap, EXACT));
  const miss = failing[failing.length >> 1];
  return verdict(
    "wrong",
    "Os dois lados não são iguais",
    `Em ${name} = ${formatNumber(miss?.at ?? NaN)}, o esquerdo vale ${formatNumber(miss?.left ?? NaN)}, e o direito, ${formatNumber(miss?.right ?? NaN)}.`,
  );
}

// ------------------------------------------------------------------------- ao longo da solução

const conditionsOf = ({ names, other, start: [y0, v0] }: Setting) => {
  const first = `${names.dependent}(0) = ${formatNumber(y0)}`;
  return other ? `${first} e ${other}(0) = ${formatNumber(v0)}` : first;
};

function pathOf(setting: Setting): Point[] {
  const { t: times, y, v } = setting.solve(setting.tMax / PATH_STEPS);
  return times
    .map((t, i) => pointAt(setting, t, y[i] ?? NaN, v?.[i] ?? 0))
    .filter((_, i) => i % (PATH_STEPS / PATH_POINTS) === 0);
}

/** Sem letra livre, a conta é sobre a solução que parte das condições iniciais. */
function checkOnSolution({ equality, isPlain, free }: Pair, setting: Setting): Verdict | null {
  if (!isPlain || free.length > 0) return null;
  const { names, rates, other } = setting;
  const { dependent: y, independent: t } = names;
  const { value } = equality.bind(setting.known);
  const gap = (point: Point) => {
    const { left, right } = value(point);
    return left - right;
  };
  const path = pathOf(setting);
  const largest = (read: (point: Point) => number) =>
    path.reduce((top, point) => Math.max(top, Math.abs(read(point))), 0);
  const nudge = 1e-4;
  const steps = [
    { y: nudge * largest(({ y }) => y), v: 0 },
    { y: 0, v: nudge * largest(({ v }) => v) },
  ];
  /** Quanto a curva teria de se deslocar para a igualdade valer, em relação ao tamanho dela. */
  const errors = path.flatMap((point) => {
    const off = Math.abs(gap(point));
    const moved = steps.reduce((total, { y, v }) => {
      const [above, below] = [1, -1].map((s) =>
        gap({ ...point, y: point.y + s * y, v: point.v + s * v }),
      );
      return total + Math.abs((above ?? NaN) - (below ?? NaN)) / (2 * nudge);
    }, 0);
    return Number.isFinite(off + moved) && off + moved > 0 ? [{ point, size: off / moved }] : [];
  });
  if (errors.length === 0) return null;
  const beyond = (limit: number) => errors.filter(({ size }) => !(size <= limit));
  const holds = (limit: number) => beyond(limit).length <= errors.length / 20;
  if (holds(ROUNDED)) {
    return verdict(
      "correct",
      `Confere${holds(EXACT) ? "" : ", a menos de arredondamento"}`,
      `Os dois lados são iguais ao longo de toda a solução que parte de ${conditionsOf(setting)}.`,
    );
  }
  const failing = beyond(ROUNDED);
  const { point } = failing[failing.length >> 1] as (typeof failing)[number];
  const { left, right } = value(point);
  const second = rates[`${other}_dot`] ? ` e ${other}, ${formatNumber(point.v)}` : "";
  return verdict(
    "wrong",
    "Este passo não confere",
    `Na solução que parte de ${conditionsOf(setting)}, em ${t} = ${formatNumber(point.t)}, ${y} vale ${formatNumber(point.y)}${second}. Ali, o lado esquerdo dá ${formatNumber(left)}, e o direito, ${formatNumber(right)}.`,
  );
}

function missingConstant({ equality }: Pair, setting: Setting): Verdict {
  const { names, known, start } = setting;
  const { left, right } = equality.bind(known).value(still(0, ...start));
  return verdict(
    "partial",
    "Só a constante não confere",
    `Os dois lados variam juntos, como devem. Mas, em ${names.independent} = 0, o esquerdo vale ${formatNumber(left)}, e o direito, ${formatNumber(right)}. Falta uma constante, que sai de ${conditionsOf(setting)}.`,
  );
}

const toFind = ({ free }: Pair, setting: Setting) =>
  free.length > 0 ? ` Falta encontrar ${formatList(free)} usando ${conditionsOf(setting)}.` : "";

/** Letras cujo valor muda a derivada. As outras são constantes somadas, que somem ao derivar. */
function mattering({ equality, free }: Pair, setting: Setting): string[] {
  const { known, other } = setting;
  // Alguns pontos bastam, com uma variação qualquer: a do modelo se anula nos equilíbrios.
  const points = gridOf(setting)
    .filter((_, i) => i % 41 === 20)
    .map((point) => ({ ...point, v: other ? point.v : 1, dy: 1, dv: 1 }));
  const base = withTrials(free, known);
  const { change } = equality.bind(base);
  return free.filter((name) => {
    const { change: changed } = equality.bind({ ...base, [name]: 2.3 });
    return points.some((point) => {
      const [one, two] = [change(point), changed(point)];
      const moved = Math.abs(one.left - one.right - (two.left - two.right));
      return moved > NOISE * (one.size + two.size) + one.noise + two.noise;
    });
  });
}

const strangers = ({ free, isAlgebra }: Pair, setting: Setting) =>
  unsupported(
    isAlgebra || isSystem(setting)
      ? `Confira depois de encontrar ${formatList(free)}: sem um valor, não há o que comparar.`
      : free.length > 1
        ? `${formatList(free)} não aparecem na equação do modelo, e só uma letra pode ser a constante de integração.`
        : `${formatList(free)} não aparece na equação do modelo.`,
  );

const nowhere = unsupported("Os dois lados não têm valor na região do gráfico.");

/** Um ponto do gráfico e o que a conta diz ali, para uma curva parada e para uma que sobe. */
interface Probe {
  at: Point;
  measure: Measure;
  flat: Gap;
  moving: Gap;
}

/** Equações de primeira ordem: em cada ponto, a conta determina dy/dt, e o modelo também. */
function checkCurve(pair: Pair, setting: Setting): Verdict {
  const { names, known, f, model, bounds } = setting;
  const { dependent: y, independent: t } = names;
  const { terms, equality, isPlain, free } = pair;
  const particular = checkOnSolution(pair, setting);
  if (particular?.status === "correct") return particular;

  const special = mattering(pair, setting);
  if (special.length > 0 && (free.length > 1 || !isPlain || pair.isAlgebra))
    return strangers(pair, setting);
  const [unknown] = special;
  const trial = withTrials(free, known);
  /** A constante que multiplica é a que faz os dois lados iguais naquele ponto. */
  const measureAt = (point: Point) => {
    if (unknown === undefined) return equality.bind(trial);
    const found = solveConstant((c) => {
      const { left, right } = equality.bind({ ...trial, [unknown]: c }).value(point);
      return left - right;
    });
    return Number.isFinite(found) ? equality.bind({ ...trial, [unknown]: found }) : null;
  };
  const probes = sampleRate(() => 0, bounds).flatMap(({ t: time, y: height }): Probe[] => {
    const at = still(time, height);
    const measure = measureAt(at);
    if (!measure) return [];
    const [flat, moving] = [measure.change(at), measure.change({ ...at, v: 1, dy: 1 })];
    return Number.isFinite(flat.size + moving.size) ? [{ at, measure, flat, moving }] : [];
  });
  if (probes.length === 0) return nowhere;

  const isIdentity = [probes.map(({ flat }) => flat), probes.map(({ moving }) => moving)].every(
    (gaps) => agreementOf(gaps, NOISE) !== false,
  );
  if (isIdentity) {
    const values = probes.map(({ at, measure }) => measure.value(at));
    const isEqual = !isPlain || free.length > 0 || agreementOf(values, EXACT) !== false;
    const [first] = values;
    return isEqual
      ? verdict(
          "correct",
          "Os dois lados são iguais",
          `A igualdade vale para qualquer ${y} e ${t}, e não depende da equação do modelo.`,
        )
      : verdict(
          "wrong",
          "Os dois lados não são iguais",
          `A diferença entre eles é sempre a mesma. Em um ponto do gráfico, o esquerdo vale ${formatNumber(first?.left ?? NaN)}, e o direito, ${formatNumber(first?.right ?? NaN)}.`,
        );
  }

  /** dy/dt que a conta pede em cada ponto, ou a que pediria se faltasse multiplicar uma constante. */
  const samplesOf = (isScaled: boolean) =>
    probes.flatMap(({ at, measure, flat, moving }): Sample[] => {
      const { left, right } = isScaled ? measure.value(at) : { left: 1, right: 1 };
      const [a = NaN, b = NaN] = [flat, moving].map((gap) => gap.left * right - gap.right * left);
      const slope = a / (a - b);
      const blur = flat.noise + (flat.noise + moving.noise) * Math.abs(slope);
      const noise = (blur * Math.max(Math.abs(left), Math.abs(right))) / Math.abs(a - b);
      return Number.isFinite(slope) ? [{ t: at.t, y: at.y, v: 0, slope, noise }] : [];
    });
  /** 0 se a conta leva ao modelo; senão, o arredondamento que explica a diferença. */
  const distance = (samples: Sample[]) => {
    if (samples.length === 0) return null;
    const agrees = (g: RhsFunction) => compare({ samples, undefinedAt: null }, g).ok;
    return agrees(f) ? 0 : roundingOf(model, samples, ROUNDED, agrees);
  };
  const change = distance(samplesOf(false));
  const isConstantMissing =
    isPlain && free.length === 0 && (change !== null || distance(samplesOf(true)) !== null);
  if (isConstantMissing) return missingConstant(pair, setting);

  const isSplit = terms.every(({ kind }) => kind === "integral" || kind === "differential");
  if (change === null) return particular ?? wrongCurve(pair, probes, isSplit, unknown, setting);
  const rounded = change > 0 ? ", a menos de arredondamento" : "";
  if (!isSplit) {
    return verdict(
      "correct",
      `Confere${rounded}`,
      `Derivando os dois lados, chega-se à equação do modelo.${toFind(pair, setting)}`,
    );
  }
  return separation(terms, [y, t, names.rate], setting, rounded);
}

/** Uma conta só com integrais ou diferenciais, que já equivale ao modelo. */
function separation(
  terms: Terms,
  varying: readonly string[],
  setting: Setting,
  rounded = "",
): Verdict {
  const mixed = terms.flatMap((term) =>
    varying.filter((name) => name !== term.variable && mentions([term], name)),
  );
  if (mixed.length === 0) {
    return verdict(
      "correct",
      `Variáveis separadas corretamente${rounded}`,
      terms[0]?.kind === "integral"
        ? "Agora resolva cada integral."
        : "Agora integre os dois lados.",
    );
  }
  const { independent: t } = setting.names;
  const [a = "", b = ""] = new Set(terms.flatMap(({ variable }) => variable ?? []));
  const third = isSystem(setting) && mixed.find((name) => name !== a && name !== b);
  return verdict(
    "partial",
    `Equivale à equação do modelo${rounded}`,
    third
      ? `Ainda não dá para integrar, porque ${third} também muda. Divida uma equação pela outra para eliminar ${t}.`
      : `Ainda não dá para integrar: deixe ${a} só do lado de d${a}, e ${b}, só do lado de d${b}. Se não der para separar, veja se a equação é exata.`,
  );
}

function wrongCurve(
  { terms }: Pair,
  probes: readonly Probe[],
  isSplit: boolean,
  constant: string | undefined,
  setting: Setting,
): Verdict {
  const { dependent: y, independent: t } = setting.names;
  const failing = probes
    .map((probe) => {
      const point = pointAt(setting, probe.at.t, probe.at.y, 0);
      return { ...probe, point, gap: probe.measure.change(point) };
    })
    .filter(({ gap }) => Number.isFinite(gap.size) && differs(gap, TOLERANCE));
  const miss = failing[failing.length >> 1];
  if (!miss) return nowhere;
  const { point, gap, flat, moving } = miss;
  const where = `Em ${t} = ${formatNumber(point.t)} e ${y} = ${formatNumber(point.y)}`;
  if (isSplit) {
    const start = flat.left - flat.right;
    const slope = start / (start - (moving.left - moving.right));
    return verdict(
      "wrong",
      "Não equivale à equação do modelo",
      `${where}, esta conta dá d${y}/d${t} = ${formatNumber(slope)}, e a equação pede ${formatNumber(point.dy)}.`,
    );
  }
  const [a, b] = [formatNumber(gap.left), formatNumber(gap.right)];
  const isDerived = terms.some(({ kind }) => kind === "derivative");
  // ∫ kP dt = kPt trata P como constante, um erro comum.
  const isStuck = terms.some(
    (term) => term.kind === "integral" && term.variable === t && mentions([term], y),
  );
  return verdict(
    "wrong",
    "Este passo não confere",
    `${where}, seguindo a equação do modelo, o lado esquerdo ` +
      (isDerived
        ? `vale ${a}, e o direito, ${b}.`
        : `varia ${a} por unidade de ${t}, e o direito, ${b}.`) +
      (isStuck ? ` ${y} muda com ${t}: separe as variáveis antes de integrar.` : "") +
      (constant ? ` Aqui, ${constant} foi lida como a constante de integração.` : ""),
  );
}

/** Duas grandezas: uma energia que se conserva, ou o que não muda na órbita de um sistema. */
function checkPlane(pair: Pair, setting: Setting): Verdict {
  const { names, known, other } = setting;
  const { dependent: y, independent: t } = names;
  const { terms, equality, isPlain, free, usesModel } = pair;
  const measure = equality.bind(withTrials(free, known));
  const grid = gridOf(setting);
  if (isPlain && free.length === 0 && agreementOf(grid.map(measure.value), EXACT)) {
    return verdict(
      "correct",
      usesModel ? "Equivale à equação do modelo" : "Os dois lados são iguais",
      `A igualdade vale para qualquer ${y} e ${other}${usesModel ? "" : ", e não depende da equação do modelo"}.`,
    );
  }
  const isOrbit = isSystem(setting) && isPlain;
  const particular = checkOnSolution(pair, setting);
  if (particular?.status === "correct") return { ...particular, isOrbit };
  if (mattering(pair, setting).length > 0) return strangers(pair, setting);

  const gaps = grid.map((point) => ({ point, ...measure.change(point) }));
  const isRight = agreementOf(gaps, TOLERANCE);
  if (isRight === null) return nowhere;
  if (isRight) {
    if (isPlain && free.length === 0) return missingConstant(pair, setting);
    if (isSystem(setting) && terms.every(({ kind }) => /integral|differential/.test(kind))) {
      return separation(terms, varyingOf(setting), setting);
    }
    const found = verdict(
      "correct",
      "Confere",
      `Os dois lados variam juntos em qualquer solução da equação do modelo.${toFind(pair, setting)}`,
    );
    return { ...found, isOrbit };
  }
  const nullcline = isPlain && free.length === 0 ? nullclineOf(measure, gaps, setting) : null;
  if (nullcline) return nullcline;
  if (particular) return particular;
  // O ponto em que a diferença mais aparece; no centro do gráfico, tudo é zero.
  const miss = gaps
    .filter((gap) => Number.isFinite(gap.size) && differs(gap, TOLERANCE))
    .reduce((worst, gap) => (gap.size > worst.size ? gap : worst));
  const { point } = miss;
  return verdict(
    "wrong",
    "Este passo não confere",
    `Em ${t} = ${formatNumber(point.t)}, com ${y} = ${formatNumber(point.y)} e ${other} = ${formatNumber(point.v)}, ` +
      `o lado esquerdo varia ${formatNumber(miss.left)} por unidade de ${t}, e o direito, ${formatNumber(miss.right)}.`,
  );
}

/** Em um sistema, `x(a - by) = 0` é `x' = 0`: vale onde x não muda. */
function nullclineOf(
  { value }: Measure,
  gaps: readonly { point: Point }[],
  setting: Setting,
): Verdict | null {
  if (!isSystem(setting)) return null;
  const { names, other } = setting;
  const { dependent: y } = names;
  const sides = gaps.flatMap(({ point }) => {
    const { left, right, size } = value(point);
    return Number.isFinite(size) ? [{ point, gap: left - right }] : [];
  });
  const tops = (read: (side: (typeof sides)[number]) => number) =>
    sides.reduce((top, side) => (Math.abs(read(side)) > Math.abs(read(top)) ? side : top));
  /** Se a conta é a taxa vezes um número. */
  const isRate = (key: "dy" | "dv") => {
    if (sides.length === 0) return false;
    const largest = tops(({ gap }) => gap);
    const factor = largest.gap / largest.point[key];
    return sides.every(
      ({ point, gap }) => Math.abs(gap - factor * point[key]) <= 1e-9 * Math.abs(largest.gap),
    );
  };
  const still = isRate("dy") ? y : isRate("dv") ? other : null;
  if (still === null) return null;
  const rest = restingPoints(setting);
  return verdict(
    "correct",
    "Equação dos equilíbrios",
    `É ${still}' = 0: vale onde ${still} não muda.` +
      (rest.length > 0 && rest.length <= 6
        ? ` Junto com ${still === y ? other : y}' = 0, dá (${y}, ${other}) = ${listPoints(rest.map((e) => [e.x, e.y]))}.`
        : ""),
  );
}

const listPoints = (points: readonly (readonly number[])[]) =>
  formatList(points.map((point) => `(${point.map(formatNumber).join("; ")})`));

const restingPoints = ({ flow, bounds, span }: Setting) =>
  planeEquilibria(
    (x, y) => flow(0, x, y)[0],
    (x, y) => flow(0, x, y)[1],
    [bounds.yMin, bounds.yMax],
    span,
  );
