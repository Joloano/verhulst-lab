/** Duas equações de primeira ordem acopladas: `x' = f(t, x, y)` e `y' = g(t, x, y)`. */
import type { RhsFunction } from "./evaluator";
import { DIVERGENCE_LIMIT, MAX_STEPS, type Trajectory } from "./integrators";

export interface PairTrajectory extends Trajectory {
  /** A segunda função nos mesmos instantes; na segunda ordem, a velocidade. */
  v: number[];
}

export interface PairProblem {
  f: RhsFunction;
  g: RhsFunction;
  start: readonly [number, number];
  dt: number;
  tMax: number;
}

type State = readonly [number, number];
type Step = (problem: PairProblem, t: number, state: State) => State;

const eulerStep: Step = ({ f, g, dt }, t, [x, y]) => [x + dt * f(t, x, y), y + dt * g(t, x, y)];

const rk4Step: Step = ({ f, g, dt }, t, [x, y]) => {
  const half = dt / 2;
  const [a1, b1] = [f(t, x, y), g(t, x, y)];
  const [x2, y2] = [x + half * a1, y + half * b1];
  const [a2, b2] = [f(t + half, x2, y2), g(t + half, x2, y2)];
  const [x3, y3] = [x + half * a2, y + half * b2];
  const [a3, b3] = [f(t + half, x3, y3), g(t + half, x3, y3)];
  const [x4, y4] = [x + dt * a3, y + dt * b3];
  const [a4, b4] = [f(t + dt, x4, y4), g(t + dt, x4, y4)];
  return [x + (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4), y + (dt / 6) * (b1 + 2 * b2 + 2 * b3 + b4)];
};

function integrate(step: Step, problem: PairProblem): PairTrajectory {
  const { start, dt, tMax } = problem;
  if (!(dt > 0) || !(tMax > 0)) throw new RangeError("dt e o intervalo devem ser positivos");
  const steps = Math.floor(tMax / dt + 1e-9);
  if (steps > MAX_STEPS) throw new RangeError(`O passo dt exige mais de ${MAX_STEPS} iterações`);
  const path: PairTrajectory = { t: [0], y: [start[0]], v: [start[1]], status: "OK" };
  let state: State = start;
  for (let i = 0; i < steps; i += 1) {
    state = step(problem, i * dt, state);
    if (!state.every((value) => Number.isFinite(value) && Math.abs(value) <= DIVERGENCE_LIMIT)) {
      path.status = "DIVERGED";
      break;
    }
    path.t.push((i + 1) * dt);
    path.y.push(state[0]);
    path.v.push(state[1]);
  }
  return path;
}

export const pairByEuler = (problem: PairProblem) => integrate(eulerStep, problem);
export const pairByRk4 = (problem: PairProblem) => integrate(rk4Step, problem);

// --------------------------------------------------------------------------- equilíbrios

export type PlaneStability =
  | "stable node"
  | "unstable node"
  | "stable focus"
  | "unstable focus"
  | "saddle"
  | "center"
  /** A linearização não decide: há uma direção em que nada muda. */
  | "degenerate";

export interface PlaneEquilibrium {
  x: number;
  y: number;
  stability: PlaneStability;
  /** Autovalores da linearização: `middle ± spread`, com `i` no segundo se forem complexos. */
  eigenvalues: { middle: number; spread: number; isComplex: boolean };
}

type Range = readonly [number, number];
type Plane = (x: number, y: number) => number;

const STARTS = 14;
const TURNS = 60;

/** Derivadas de `f` e `g` no ponto, por diferenças centradas. */
function jacobian(f: Plane, g: Plane, x: number, y: number, hx: number, hy: number) {
  return {
    fx: (f(x + hx, y) - f(x - hx, y)) / (2 * hx),
    fy: (f(x, y + hy) - f(x, y - hy)) / (2 * hy),
    gx: (g(x + hx, y) - g(x - hx, y)) / (2 * hx),
    gy: (g(x, y + hy) - g(x, y - hy)) / (2 * hy),
  };
}

function classify(slopes: ReturnType<typeof jacobian>) {
  const { fx, fy, gx, gy } = slopes;
  const determinant = fx * gy - fy * gx;
  const size = Math.abs(fx) + Math.abs(gy) + Math.sqrt(Math.abs(determinant));
  // O que a derivada numérica deixa em volta do zero é arredondamento.
  const trace = Math.abs(fx + gy) <= 1e-6 * size ? 0 : fx + gy;
  const root = (trace * trace) / 4 - determinant;
  const isDouble = Math.abs(root) <= 1e-7 * size * size;
  const spread = isDouble ? 0 : Math.sqrt(Math.abs(root));
  const eigenvalues = { middle: trace / 2, spread, isComplex: !isDouble && root < 0 };
  const stability = (): PlaneStability => {
    const scale = Math.abs(fx * gy) + Math.abs(fy * gx);
    if (!(Math.abs(determinant) > 1e-7 * scale)) return "degenerate";
    if (determinant < 0) return "saddle";
    if (trace === 0) return "center";
    return `${trace < 0 ? "stable" : "unstable"} ${eigenvalues.isComplex ? "focus" : "node"}`;
  };
  return { stability: stability(), eigenvalues };
}

/**
 * Pontos em que nada muda, `f = g = 0`, dentro dos intervalos, com o tipo dado pela linearização.
 *
 * O método de Newton parte de uma grade de pontos: cada equilíbrio é achado a partir de vários.
 */
export function planeEquilibria(f: Plane, g: Plane, xs: Range, ys: Range): PlaneEquilibrium[] {
  const [width, height] = [xs[1] - xs[0], ys[1] - ys[0]];
  const [hx, hy] = [width * 1e-5, height * 1e-5];
  const grid = Array.from({ length: STARTS }, (_, i) => (i + 0.5) / STARTS);
  const typical = (h: Plane) =>
    grid.reduce((top, i) => {
      const value = Math.abs(h(xs[0] + i * width, ys[1] - i * height));
      return Number.isFinite(value) ? Math.max(top, value) : top;
    }, 0) || 1;
  const [fScale, gScale] = [typical(f), typical(g)];
  const found: PlaneEquilibrium[] = [];
  for (const i of grid) {
    for (const j of grid) {
      let [x, y] = [xs[0] + i * width, ys[0] + j * height];
      for (let turn = 0; turn < TURNS; turn += 1) {
        const { fx, fy, gx, gy } = jacobian(f, g, x, y, hx, hy);
        const determinant = fx * gy - fy * gx;
        const [a, b] = [f(x, y), g(x, y)];
        const [dx, dy] = [(b * fy - a * gy) / determinant, (a * gx - b * fx) / determinant];
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) break;
        x += dx;
        y += dy;
        if (Math.abs(dx) < 1e-10 * width && Math.abs(dy) < 1e-10 * height) break;
      }
      const isRest = Math.abs(f(x, y)) <= 1e-7 * fScale && Math.abs(g(x, y)) <= 1e-7 * gScale;
      const isInside =
        x >= xs[0] - 1e-6 * width &&
        x <= xs[1] + 1e-6 * width &&
        y >= ys[0] - 1e-6 * height &&
        y <= ys[1] + 1e-6 * height;
      const isNew = found.every(
        (other) => Math.abs(other.x - x) > 1e-4 * width || Math.abs(other.y - y) > 1e-4 * height,
      );
      if (!isRest || !isInside || !isNew) continue;
      // Um zero que saiu como 3e-15 é zero.
      const tidy = (value: number, size: number) => (Math.abs(value) < 1e-8 * size ? 0 : value);
      const point = { x: tidy(x, width), y: tidy(y, height) };
      found.push({ ...point, ...classify(jacobian(f, g, point.x, point.y, hx, hy)) });
    }
  }
  return found.sort((one, other) => one.x - other.x || one.y - other.y);
}
