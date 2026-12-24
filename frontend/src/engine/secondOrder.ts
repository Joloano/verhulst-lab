/** Equações `y'' = f(t, y, y')`, tratadas como um sistema de duas de primeira ordem. */
import type { RhsFunction } from "./evaluator";
import { pairByEuler, pairByRk4, type PairProblem, type PairTrajectory } from "./system";

/** Posição e velocidade ao longo do tempo. */
export type Motion = PairTrajectory;

export interface MotionProblem {
  f: RhsFunction;
  y0: number;
  v0: number;
  dt: number;
  tMax: number;
}

/** A velocidade é a segunda função do sistema: `y' = v` e `v' = f(t, y, v)`. */
const asPair = ({ f, y0, v0, dt, tMax }: MotionProblem): PairProblem => ({
  f: (_t, _y, v = 0) => v, g: f, start: [y0, v0], dt, tMax,
});

export const motionByEuler = (problem: MotionProblem): Motion => pairByEuler(asPair(problem));
export const motionByRk4 = (problem: MotionProblem): Motion => pairByRk4(asPair(problem));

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
