import type { RhsFunction } from "./evaluator";

export const DIVERGENCE_LIMIT = 1e9;
export const MAX_STEPS = 100_000;

export interface InitialValueProblem {
  f: RhsFunction;
  y0: number;
  dt: number;
  tMax: number;
  t0?: number;
}

export interface Trajectory {
  t: number[];
  y: number[];
  /** Em `DIVERGED`, os pontos param no último valor válido. */
  status: "OK" | "DIVERGED";
}

export interface ErrorMetrics {
  max: number;
  rmse: number;
}

type Step = (f: RhsFunction, t: number, y: number, dt: number) => number;

const eulerStep: Step = (f, t, y, dt) => y + dt * f(t, y);

export const rk4Step: Step = (f, t, y, dt) => {
  const half = dt / 2;
  const k1 = f(t, y);
  const k2 = f(t + half, y + half * k1);
  const k3 = f(t + half, y + half * k2);
  const k4 = f(t + dt, y + dt * k3);
  return y + (dt / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
};

const isBounded = (y: number) => Number.isFinite(y) && Math.abs(y) <= DIVERGENCE_LIMIT;

function stepCount(dt: number, t0: number, tMax: number): number {
  if (!(dt > 0) || !(tMax > t0)) throw new RangeError("dt e o intervalo devem ser positivos");
  // A folga evita perder o último passo por arredondamento (20 / 0.1 = 199.99...).
  const steps = Math.floor((tMax - t0) / dt + 1e-9);
  if (steps > MAX_STEPS) throw new RangeError(`O passo dt exige mais de ${MAX_STEPS} iterações`);
  return steps;
}

function integrate(step: Step, { f, y0, dt, tMax, t0 = 0 }: InitialValueProblem): Trajectory {
  const steps = stepCount(dt, t0, tMax);
  if (!isBounded(y0)) return { t: [], y: [], status: "DIVERGED" };
  const t = [t0];
  const y = [y0];
  let current = y0;
  for (let i = 0; i < steps; i += 1) {
    current = step(f, t0 + i * dt, current, dt);
    if (!isBounded(current)) return { t, y, status: "DIVERGED" };
    t.push(t0 + (i + 1) * dt);
    y.push(current);
  }
  return { t, y, status: "OK" };
}

export const integrateEuler = (problem: InitialValueProblem) => integrate(eulerStep, problem);
export const integrateRk4 = (problem: InitialValueProblem) => integrate(rk4Step, problem);

/**
 * Quando a curva, que começa positiva, chega a zero; `null` se não chega. `between` dá o valor em
 * um instante entre o ponto `from` e o seguinte.
 */
export function timeOfZero(
  { t, y }: Trajectory,
  between: (time: number, from: { t: number; y: number }) => number,
): number | null {
  const next = y.findIndex((value) => value < 0);
  const [start, value, end] = [t[next - 1], y[next - 1], t[next]];
  if (!((y[0] ?? 0) > 0) || start === undefined || value === undefined || end === undefined) {
    return null;
  }
  let [low, high] = [start, end];
  while (high - low > 1e-9 * high) {
    const middle = (low + high) / 2;
    if (between(middle, { t: start, y: value }) < 0) high = middle;
    else low = middle;
  }
  return high;
}

/** Amostra uma função explícita ou uma solução analítica na malha de `dt`. */
export function sampleFunction(
  g: (t: number) => number,
  { dt, tMax, t0 = 0 }: Pick<InitialValueProblem, "dt" | "tMax" | "t0">,
): Trajectory {
  const steps = stepCount(dt, t0, tMax);
  const t: number[] = [];
  const y: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const time = t0 + i * dt;
    const value = g(time);
    if (!isBounded(value)) return { t, y, status: "DIVERGED" };
    t.push(time);
    y.push(value);
  }
  return { t, y, status: "OK" };
}

export function logisticSolution(r: number, K: number, P0: number): (t: number) => number {
  if (!(P0 > 0) || !(K > 0) || r === 0) {
    throw new RangeError("A solução analítica exige P0 > 0, K > 0 e r != 0");
  }
  const c = (K - P0) / P0;
  return (t) => K / (1 + c * Math.exp(-r * t));
}

/** `null` quando não há ponto comparável. */
export function errorMetrics(
  numeric: Trajectory,
  exact: (t: number) => number,
): ErrorMetrics | null {
  let max = 0;
  let squares = 0;
  let count = 0;
  numeric.t.forEach((t, i) => {
    const error = Math.abs((numeric.y[i] as number) - exact(t));
    if (!Number.isFinite(error)) return;
    max = Math.max(max, error);
    squares += error * error;
    count += 1;
  });
  return count === 0 ? null : { max, rmse: Math.sqrt(squares / count) };
}
