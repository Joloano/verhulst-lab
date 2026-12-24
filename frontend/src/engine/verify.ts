/** Confere se uma função satisfaz uma equação diferencial, derivando-a numericamente. */
import { compileExpression, type RhsFunction } from "./evaluator";

/** Um ponto da curva, com as derivadas dela ali. */
export interface Sample {
  t: number;
  y: number;
  /** Primeira derivada. */
  v: number;
  /** Derivada mais alta, a que a equação determina. */
  slope: number;
  /** Erro estimado de `slope`, quando ela vem de uma derivada numérica. */
  noise?: number;
}

export interface Observation {
  samples: Sample[];
  /** Primeiro instante em que a função não tem valor. */
  undefinedAt: number | null;
}

export interface Comparison {
  ok: boolean;
  /** Ponto em que a taxa da curva difere da pedida, para mostrar o erro. */
  mismatch: { t: number; slope: number; expected: number } | null;
}

const SAMPLES = 100;
const RELATIVE = 1e-4;
/** Fração dos pontos que precisa concordar; perto de um polo a derivada numérica falha. */
const AGREEMENT = 0.95;

/** Metade uniforme e metade concentrada no início, onde soluções rápidas se decidem. */
function instants(tMax: number): number[] {
  const first = 1e-4 * tMax;
  const span = tMax - 2 * first;
  const spread = Array.from({ length: SAMPLES }, (_, i) => first + (span * i) / (SAMPLES - 1));
  const early = spread.map((_, i) => first + span * 10 ** (-4 * (1 - i / (SAMPLES - 1))));
  return [...spread, ...early].sort((a, b) => a - b);
}

interface Estimate {
  value: number;
  noise: number;
}

/** Erro relativo das contas, com folga. */
const ROUNDING = 1e-15;
const REFINEMENTS = 9;

/**
 * Derivada numérica com o passo que melhor a determina.
 *
 * Um passo grande perde a curva, e um pequeno vira arredondamento. O certo depende da escala do
 * problema, que vai de microssegundos em um circuito a bilhões de anos em um decaimento: aqui, o
 * passo diminui até duas estimativas seguidas concordarem o máximo possível.
 */
function refine(at: (h: number) => { value: number; size: number }, reach: number): Estimate {
  let best: Estimate = { value: NaN, noise: Infinity };
  let last = NaN;
  for (let i = 0; i < REFINEMENTS; i += 1) {
    const { value, size } = at(reach * 10 ** (-i / 2));
    const noise = Math.max(Math.abs(value - last), size * ROUNDING);
    if (noise < best.noise) best = { value, noise };
    last = value;
  }
  return best;
}

/** Deriva a curva em vários instantes, até a ordem da equação. */
export function observe(y: (t: number) => number, tMax: number, order: 1 | 2): Observation {
  const samples: Sample[] = [];
  for (const t of instants(tMax)) {
    const middle = y(t);
    if (!Number.isFinite(middle)) return { samples, undefinedAt: t };
    const reach = Math.min(t / 2, tMax / 100);
    const around = (h: number) => [y(t - 2 * h), y(t - h), y(t + h), y(t + 2 * h)] as const;
    const first = refine((h) => {
      const [a, b, d, e] = around(h);
      return { value: (a - 8 * b + 8 * d - e) / (12 * h), size: Math.abs(middle) / h };
    }, reach);
    const highest =
      order === 1
        ? first
        : refine((h) => {
            const [a, b, d, e] = around(h);
            const value = (-a + 16 * b - 30 * middle + 16 * d - e) / (12 * h * h);
            return { value, size: (4 * Math.abs(middle)) / (h * h) };
          }, reach);
    samples.push({ t, y: middle, v: first.value, slope: highest.value, noise: highest.noise });
  }
  return { samples, undefinedAt: null };
}

/** Derivada em `t = 0`. Só olha para a frente: a função pode não existir antes. */
export const initialRate = (y: (t: number) => number, tMax: number): number =>
  refine(
    (h) => ({
      value: (-3 * y(0) + 4 * y(h) - y(2 * h)) / (2 * h),
      size: Math.abs(y(0)) / h,
    }),
    tMax / 1000,
  ).value;

/** Se a derivada é nítida o bastante para mostrar um erro. Em uma curva já parada, não é. */
const isTelling = (size: number, noise = 0) => RELATIVE * size > noise;

/** Compara, em cada ponto, a taxa observada com a que a equação pede. */
export function compare({ samples, undefinedAt }: Observation, f: RhsFunction): Comparison {
  const failures: NonNullable<Comparison["mismatch"]>[] = [];
  let compared = 0;
  for (const { t, y, v, slope, noise } of samples) {
    const expected = f(t, y, v);
    const size = Math.abs(slope) + Math.abs(expected);
    // Um valor que não existe conta como erro.
    if (Number.isFinite(size) && !isTelling(size, noise)) continue;
    compared += 1;
    if (!(Math.abs(slope - expected) <= RELATIVE * size)) failures.push({ t, slope, expected });
  }
  const ok = undefinedAt === null && failures.length <= compared * (1 - AGREEMENT);
  return { ok, mismatch: ok ? null : (failures[failures.length >> 1] ?? null) };
}

/** Trechos em que uma solução pronta é conferida; os mesmos da curva desenhada. */
export const CHECKED_STEPS = 400;

/** Se a curva dá um salto entre dois instantes. Um salto de verdade não diminui visto de perto. */
function jumps(y: (t: number) => number, start: number, end: number, direction: number): boolean {
  let [a, b] = [start, end];
  const size = Math.abs(y(b) - y(a));
  for (let turn = 0; turn < 50; turn += 1) {
    const middle = (a + b) / 2;
    const value = y(middle);
    if (!Number.isFinite(value)) return true;
    if ((value - y(a)) * direction < 0) b = middle;
    else a = middle;
  }
  return Math.abs(y(b) - y(a)) >= size;
}

/**
 * Até quando uma fórmula pronta é mesmo a solução; 0 se não vale nem no começo.
 *
 * Ela deixa de valer em dois casos. Encontrada para `y > 0`, erra quando a curva muda de sinal e a
 * equação tem |y|: a derivada deixa de bater. E a de uma curva que explode continua depois da
 * assíntota, por outro ramo que também satisfaz a equação, mas não é a solução: ali a curva salta
 * contra o sentido em que vinha.
 */
export function validUntil(y: (t: number) => number, f: RhsFunction, tMax: number): number {
  const step = tMax / CHECKED_STEPS;
  const h = step / 200;
  let largest = Math.abs(y(0));
  for (let i = 0; i < CHECKED_STEPS; i += 1) {
    const [start, end] = [i * step, (i + 1) * step];
    const middle = start + step / 2;
    const [from, to, at] = [y(start), y(end), y(middle)];
    const [a, b, d, e] = [y(middle - 2 * h), y(middle - h), y(middle + h), y(middle + 2 * h)];
    const slope = (a - 8 * b + 8 * d - e) / (12 * h);
    const expected = f(middle, at);
    const size = Math.abs(slope) + Math.abs(expected);
    largest = Math.max(largest, Math.abs(at));
    // Variações que nem aparecem no gráfico são só arredondamento.
    const isStill = size * tMax <= 1e-6 * largest;
    const agrees = isStill || Math.abs(slope - expected) <= 1e-3 * size;
    if (!agrees || !Number.isFinite(to)) return start;
    const direction = Math.sign(f(start, from));
    const isBackward = (to - from) * direction < -1e-9 * largest;
    if (isBackward && jumps(y, start, end, direction)) return start;
  }
  return Infinity;
}

interface Region {
  tMin: number;
  tMax: number;
  yMin: number;
  yMax: number;
}

/** Valores de um lado direito em uma grade de pontos. */
export function sampleRate(g: RhsFunction, { tMin, tMax, yMin, yMax }: Region): Sample[] {
  const steps = 12;
  const samples: Sample[] = [];
  for (let i = 0; i <= steps; i += 1) {
    for (let j = 0; j <= steps; j += 1) {
      const t = tMin + ((tMax - tMin) * i) / steps;
      const y = yMin + ((yMax - yMin) * (j + 0.5)) / (steps + 1);
      // Em segunda ordem, a velocidade também varia de ponto a ponto.
      const v = ((i * 7 + j * 3) % 11) - 5;
      samples.push({ t, y, v, slope: g(t, y, v) });
    }
  }
  return samples;
}

/** Se `f` dá, em toda a grade, os valores já calculados com o outro lado direito. */
export function sameRate(samples: readonly Sample[], f: RhsFunction): boolean {
  let compared = 0;
  for (const { t, y, v, slope } of samples) {
    const value = f(t, y, v);
    // Um lado pode não existir em alguns pontos: x'x'' = -4xx', isolada, divide por x'.
    if (!Number.isFinite(value) || !Number.isFinite(slope)) continue;
    compared += 1;
    if (!(Math.abs(value - slope) <= 1e-6 * (Math.abs(value) + Math.abs(slope)) + 1e-9)) {
      return false;
    }
  }
  return compared >= samples.length / 4;
}

/** Uma equação com os valores atuais das constantes. */
export interface Model {
  expression: string;
  independent: string;
  dependent: string;
  rate: string;
  values: Readonly<Record<string, number>>;
}

/** Os números escritos na equação também são constantes que alguém pode ter arredondado. */
function nameNumbers(expression: string): { source: string; numbers: Record<string, number> } {
  const numbers: Record<string, number> = {};
  // Expoentes ficam de fora: em `x^2`, o 2 faz parte da forma da equação.
  const source = expression.replace(
    /\^\s*\d+(?:\.\d+)?|[A-Za-z]\w*|\d+(?:\.\d+)?/g,
    (token) => {
      if (!/^\d/.test(token)) return token;
      const name = `n__${Object.keys(numbers).length}`;
      numbers[name] = Number(token);
      return name;
    },
  );
  return { source, numbers };
}

const dot = (a: readonly number[], b: readonly number[]) =>
  a.reduce((total, value, i) => total + value * (b[i] ?? 0), 0);

/**
 * Mínimos quadrados por gradientes conjugados, com um peso pequeno contra mudanças grandes.
 *
 * Em `(E - R I)/L`, dobrar as três constantes não muda nada: o peso escolhe a menor mudança e
 * impede que o ruído da derivada numérica cresça nessas direções. O que ele deixa por corrigir
 * em uma volta, a seguinte corrige.
 */
function leastSquares(matrix: readonly number[][], values: readonly number[]): number[] {
  const penalty = 1e-4 * Math.sqrt(matrix.reduce((top, column) => Math.max(top, dot(column, column)), 0));
  const columns = matrix.map((column, j) => [
    ...column, ...matrix.map((_, i) => (i === j ? penalty : 0)),
  ]);
  const target = [...values, ...matrix.map(() => 0)];
  const solution = columns.map(() => 0);
  const residual = [...target];
  let gradient = columns.map((column) => dot(column, residual));
  let direction = [...gradient];
  let size = dot(gradient, gradient);
  const enough = size * 1e-24;
  for (let turn = 0; turn < 4 * columns.length && size > enough; turn += 1) {
    const image = residual.map((_, i) =>
      columns.reduce((total, column, j) => total + (column[i] ?? 0) * (direction[j] ?? 0), 0),
    );
    const length = dot(image, image);
    if (!(length > 0)) break;
    const step = size / length;
    solution.forEach((_, j) => (solution[j] = (solution[j] ?? 0) + step * (direction[j] ?? 0)));
    residual.forEach((_, i) => (residual[i] = (residual[i] ?? 0) - step * (image[i] ?? 0)));
    gradient = columns.map((column) => dot(column, residual));
    const next = dot(gradient, gradient);
    direction = gradient.map((value, j) => value + (next / size) * (direction[j] ?? 0));
    size = next;
  }
  return solution;
}

/** Pontos que bastam para encontrar as constantes; todos são usados depois, para confirmar. */
const FIT_POINTS = 60;
const FIT_TURNS = 4;

/**
 * Quanto as constantes da equação precisariam mudar para explicar os pontos: 0,01 é 1%.
 *
 * Quem arredonda uma constante resolve, sem erro, uma equação vizinha. Encontrá-la separa o
 * arredondamento de um erro de conta, por menor que seja a diferença entre as curvas.
 * `null` se nenhuma vizinha explica, pelo critério de `agrees`.
 */
export function roundingOf(
  { expression, independent, dependent, rate, values }: Model,
  samples: readonly Sample[],
  limit: number,
  agrees: (f: RhsFunction) => boolean,
): number | null {
  const { source, numbers } = nameNumbers(expression);
  const family = compileExpression(source, independent, dependent, rate);
  const names = family.parameters;
  const original: Record<string, number> = { ...values, ...numbers };
  const stride = Math.max(1, Math.floor(samples.length / FIT_POINTS));
  const points = samples.filter((point, i) => i % stride === 0 && Number.isFinite(point.slope));
  const at = (constants: Record<string, number>) => {
    const f = family.bind(constants);
    return points.map(({ t, y, v }) => f(t, y, v));
  };

  let constants = original;
  for (let turn = 0; turn < FIT_TURNS; turn += 1) {
    const expected = at(constants);
    // O erro é relativo em cada ponto, como na conferência.
    const weights = points.map(({ slope, noise }, i) => {
      const size = Math.abs(slope) + Math.abs(expected[i] ?? NaN);
      return Number.isFinite(size) && isTelling(size, noise) ? 1 / size : 0;
    });
    const weigh = (list: number[]) =>
      list.map((value, i) => (weights[i] === 0 ? 0 : value * (weights[i] ?? 0)));
    const nudge = 1e-4;
    const columns = names.map((name) => {
      const value = constants[name] ?? 0;
      const above = at({ ...constants, [name]: value * (1 + nudge) });
      const below = at({ ...constants, [name]: value * (1 - nudge) });
      return weigh(above.map((high, i) => (high - (below[i] ?? NaN)) / (2 * nudge)));
    });
    const change = leastSquares(
      columns,
      weigh(points.map(({ slope }, i) => slope - (expected[i] ?? NaN))),
    );
    if (!change.every(Number.isFinite)) return null;
    constants = Object.fromEntries(
      Object.entries(constants).map(([name, value]) => {
        const j = names.indexOf(name);
        return [name, j === -1 ? value : value * (1 + (change[j] ?? 0))];
      }),
    );
  }
  const change = names.reduce((largest, name) => {
    const [before = 0, after = 0] = [original[name], constants[name]];
    return before === 0 ? largest : Math.max(largest, Math.abs(after / before - 1));
  }, 0);
  return change <= limit && agrees(family.bind(constants)) ? change : null;
}
