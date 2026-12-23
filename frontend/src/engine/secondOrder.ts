/** Equações `y'' = f(t, y, y')`, tratadas como um sistema de duas de primeira ordem. */
import type { RhsFunction } from "./evaluator";
import { DIVERGENCE_LIMIT, MAX_STEPS, type Trajectory } from "./integrators";

export interface Motion extends Trajectory {
  /** Velocidade, `y'`, nos mesmos instantes. */
  v: number[];
}

export interface MotionProblem {
  f: RhsFunction;
  y0: number;
  v0: number;
  dt: number;
  tMax: number;
}

type State = readonly [y: number, v: number];
type Step = (f: RhsFunction, t: number, state: State, dt: number) => State;

const eulerStep: Step = (f, t, [y, v], dt) => [y + dt * v, v + dt * f(t, y, v)];

const rk4Step: Step = (f, t, [y, v], dt) => {
  const half = dt / 2;
  const a1 = f(t, y, v);
  const v2 = v + half * a1;
  const a2 = f(t + half, y + half * v, v2);
  const v3 = v + half * a2;
  const a3 = f(t + half, y + half * v2, v3);
  const v4 = v + dt * a3;
  const a4 = f(t + dt, y + dt * v3, v4);
  return [
    y + (dt / 6) * (v + 2 * v2 + 2 * v3 + v4),
    v + (dt / 6) * (a1 + 2 * a2 + 2 * a3 + a4),
  ];
};

function integrate(step: Step, { f, y0, v0, dt, tMax }: MotionProblem): Motion {
  if (!(dt > 0) || !(tMax > 0)) throw new RangeError("dt e o intervalo devem ser positivos");
  const steps = Math.floor(tMax / dt + 1e-9);
  if (steps > MAX_STEPS) throw new RangeError(`O passo dt exige mais de ${MAX_STEPS} iterações`);
  const motion: Motion = { t: [0], y: [y0], v: [v0], status: "OK" };
  let state: State = [y0, v0];
  for (let i = 0; i < steps; i += 1) {
    state = step(f, i * dt, state, dt);
    if (!state.every((value) => Number.isFinite(value) && Math.abs(value) <= DIVERGENCE_LIMIT)) {
      motion.status = "DIVERGED";
      break;
    }
    motion.t.push((i + 1) * dt);
    motion.y.push(state[0]);
    motion.v.push(state[1]);
  }
  return motion;
}

export const motionByEuler = (problem: MotionProblem) => integrate(eulerStep, problem);
export const motionByRk4 = (problem: MotionProblem) => integrate(rk4Step, problem);

export type Regime = "undamped" | "under" | "critical" | "over" | "unstable";

/** `y'' = -2γy' - ω²y + g`, com coeficientes constantes. */
export interface LinearMotion {
  regime: Regime;
  /** Amortecimento γ. */
  damping: number;
  /** Quadrado da frequência natural; negativo quando a força afasta do equilíbrio. */
  stiffness: number;
  /** Posição de equilíbrio. */
  rest: number;
  /** Período da oscilação, se houver. */
  period: number | null;
  solution: (t: number) => number;
}

/** Reconhece pelos valores de `f` uma equação linear de coeficientes constantes e a resolve. */
export function solveLinear(f: RhsFunction, y0: number, v0: number): LinearMotion | null {
  const g = f(0, 0, 0);
  const a = f(0, 1, 0) - g;
  const b = f(0, 0, 1) - g;
  const probes = [[0.7, 2.3, -1.1], [3.1, -4.2, 5.3], [11.9, 17, 0.4]] as const;
  const scale = Math.abs(a) + Math.abs(b) + Math.abs(g);
  const linear = probes.every(
    ([t, y, v]) => Math.abs(f(t, y, v) - (g + a * y + b * v)) <= 1e-9 * (1 + scale) * 20,
  );
  if (!linear || !Number.isFinite(scale) || a === 0) return null;
  const damping = -b / 2;
  const stiffness = -a;
  const rest = g / stiffness;
  const c = y0 - rest;
  const discriminant = damping * damping - stiffness;
  const decay = (t: number) => Math.exp(-damping * t);
  const base = { damping, stiffness, rest };
  const regime = (stable: Regime): Regime => (damping < 0 || stiffness < 0 ? "unstable" : stable);
  // Perto do caso crítico, as duas outras fórmulas dividem por quase zero.
  if (Math.abs(discriminant) <= 1e-9 * (damping * damping + Math.abs(stiffness))) {
    const slope = v0 + damping * c;
    const solution = (t: number) => rest + decay(t) * (c + slope * t);
    return { ...base, regime: regime("critical"), period: null, solution };
  }
  if (discriminant < 0) {
    const w = Math.sqrt(-discriminant);
    const s = (v0 + damping * c) / w;
    const solution = (t: number) => rest + decay(t) * (c * Math.cos(w * t) + s * Math.sin(w * t));
    const calm = damping === 0 ? "undamped" : "under";
    return { ...base, regime: regime(calm), period: (2 * Math.PI) / w, solution };
  }
  const root = Math.sqrt(discriminant);
  const [r1, r2] = [-damping + root, -damping - root];
  const c1 = (v0 - r2 * c) / (r1 - r2);
  const solution = (t: number) => rest + c1 * Math.exp(r1 * t) + (c - c1) * Math.exp(r2 * t);
  return { ...base, regime: regime("over"), period: null, solution };
}
