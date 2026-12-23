export type Stability = "STABLE" | "UNSTABLE" | "SEMI_STABLE";

export interface Equilibrium {
  y: number;
  stability: Stability;
}

export interface InflectionPoint {
  y: number;
  /** Taxa dy/dt no ponto. */
  rate: number;
}

export interface PhasePortrait {
  y: number[];
  rate: number[];
  equilibria: Equilibrium[];
  inflections: InflectionPoint[];
}

type Autonomous = (y: number) => number;

const SAMPLES = 400;
const BISECTIONS = 20;

function bisect(f: Autonomous, low: number, high: number): number {
  let a = low;
  let b = high;
  const signA = Math.sign(f(a));
  for (let i = 0; i < BISECTIONS; i += 1) {
    const middle = (a + b) / 2;
    const sign = Math.sign(f(middle));
    if (sign === 0) return middle;
    if (sign === signA) a = middle;
    else b = middle;
  }
  return (a + b) / 2;
}

/** Zeros de `f` nos nós ou entre nós com troca de sinal; descarta trocas causadas por polos. */
function findRoots(f: Autonomous, nodes: number[]): number[] {
  const values = nodes.map(f);
  const roots: number[] = [];
  nodes.forEach((node, i) => {
    const value = values[i] as number;
    if (value === 0) {
      roots.push(node);
      return;
    }
    const next = values[i + 1];
    const nextNode = nodes[i + 1];
    if (next === undefined || nextNode === undefined || !(value * next < 0)) return;
    const root = bisect(f, node, nextNode);
    if (Math.abs(f(root)) <= Math.max(Math.abs(value), Math.abs(next))) roots.push(root);
  });
  return roots;
}

function classify(f: Autonomous, y: number, epsilon: number): Stability {
  // Na borda do domínio (ex.: Gompertz em P = 0) só um dos lados é finito.
  const below = f(y - epsilon);
  const above = f(y + epsilon);
  const attractsBelow = Number.isFinite(below) ? below > 0 : above < 0;
  const attractsAbove = Number.isFinite(above) ? above < 0 : below > 0;
  if (attractsBelow && attractsAbove) return "STABLE";
  return attractsBelow || attractsAbove ? "SEMI_STABLE" : "UNSTABLE";
}

/** Instantes irracionais entre si, para não coincidir com zeros de termos periódicos. */
const PROBE_TIMES = [0.1234567, 1, Math.SQRT2, Math.E, Math.PI * 1.7, 7.3891];

/** Valores que anulam f(t, y) em todo t: os equilíbrios de uma EDO não autônoma. */
export function constantSolutions(
  f: (t: number, y: number) => number,
  yMin: number,
  yMax: number,
): number[] {
  const { rate, equilibria } = analyzePhase((y) => f(PROBE_TIMES[0] as number, y), yMin, yMax);
  const scale = rate.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, Math.abs(v)) : m), 0);
  return equilibria
    .map((point) => point.y)
    .filter((y) => PROBE_TIMES.every((t) => Math.abs(f(t, y)) <= scale * 1e-5));
}

export function analyzePhase(f: Autonomous, yMin: number, yMax: number): PhasePortrait {
  if (!(yMax > yMin)) throw new RangeError("O intervalo de y deve ser crescente");
  const span = yMax - yMin;
  const nodes = Array.from({ length: SAMPLES + 1 }, (_, i) => yMin + (span * i) / SAMPLES);
  const rate = nodes.map(f);
  const scale = rate.reduce((m, v) => (Number.isFinite(v) ? Math.max(m, Math.abs(v)) : m), 0);
  if (scale === 0) return { y: nodes, rate, equilibria: [], inflections: [] };

  const h = span * 1e-5;
  const slope: Autonomous = (y) => (f(y + h) - f(y - h)) / (2 * h);
  const roots = findRoots(f, nodes);
  const isNew = (y: number) => roots.every((root) => Math.abs(root - y) > span * 1e-4);

  // Zero removível: f é indefinida no nó, mas tende a 0 (P * ln(K / P) em P = 0).
  nodes.forEach((node, i) => {
    if (Number.isFinite(rate[i])) return;
    const near = [node - span * 1e-9, node + span * 1e-9].map(f);
    if (near.some((v) => Math.abs(v) < scale * 1e-6) && isNew(node)) roots.push(node);
  });

  const inflections: InflectionPoint[] = [];
  for (const y of findRoots(slope, nodes.slice(1, -1))) {
    // Raiz dupla: f toca o zero sem trocar de sinal (colheita em h = rK/4).
    if (Math.abs(f(y)) < scale * 1e-9) {
      if (isNew(y)) roots.push(y);
    } else if (isNew(y)) inflections.push({ y, rate: f(y) });
  }

  const equilibria = roots
    .sort((a, b) => a - b)
    .map((y) => ({ y, stability: classify(f, y, h) }));
  return { y: nodes, rate, equilibria, inflections };
}
