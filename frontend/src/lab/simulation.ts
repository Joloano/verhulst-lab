import { type ParsedEquation, rateName } from "../api/math";
import { directionField, type FieldBounds, type FieldSegment } from "../engine/directionField";
import { compileExpression, ExpressionError, type RhsFunction } from "../engine/evaluator";
import {
  errorMetrics,
  type ErrorMetrics,
  integrateEuler,
  integrateRk4,
  sampleFunction,
  type Trajectory,
} from "../engine/integrators";
import { CHECKED_STEPS, validUntil } from "../engine/verify";
import {
  type LinearMotion,
  type Motion,
  motionByEuler,
  motionByRk4,
  solveLinear,
} from "../engine/secondOrder";
import { analyzePhase, constantSolutions, type PhasePortrait } from "../engine/phase";
import type { LabSnapshot } from "./snapshot";

export interface OdeSimulation {
  kind: "ode";
  rk4: Trajectory;
  euler: Trajectory;
  analytic: Trajectory | null;
  /** Erros contra a solução analítica; `null` quando ela não existe. */
  errors: { rk4: ErrorMetrics | null; euler: ErrorMetrics | null } | null;
  /** Distância entre Euler e RK4 nos instantes em comum. */
  gap: ErrorMetrics | null;
  /** `null` em EDOs não autônomas. */
  phase: PhasePortrait | null;
  /** Soluções constantes de uma EDO não autônoma; vazio nas autônomas, que usam `phase`. */
  constants: number[];
  field: FieldSegment[];
  bounds: FieldBounds;
}

export interface ExplicitSimulation {
  kind: "explicit";
  curve: Trajectory;
  bounds: FieldBounds;
}

export interface MotionSimulation {
  kind: "motion";
  rk4: Motion;
  euler: Motion;
  /** Existe quando a equação é linear, com coeficientes constantes e sem força variável. */
  linear: LinearMotion | null;
  analytic: Trajectory | null;
  errors: OdeSimulation["errors"];
  gap: ErrorMetrics | null;
  bounds: FieldBounds;
  /** Faixa de velocidades, no plano de fase. */
  speeds: [number, number];
  /** Direções no plano de fase; vazio se a equação depende do tempo. */
  flow: FieldSegment[];
}

export type Simulation = OdeSimulation | MotionSimulation | ExplicitSimulation;
export type SimulationResult = { ok: true; data: Simulation } | { ok: false; error: string };

type Inputs = Pick<LabSnapshot, "values" | "y0" | "dt" | "tMax"> & { v0?: number };

/** Pontos da curva analítica, independentes do `dt` numérico. */
const ANALYTIC_POINTS = CHECKED_STEPS;

function verticalBounds(
  curves: Trajectory[],
  y0: number,
  capacity: number | undefined,
): [number, number] {
  let low = Math.min(0, y0);
  let high = Math.max(y0, (capacity ?? 0) * 1.1);
  const reference = Math.max(Math.abs(y0), Math.abs(capacity ?? 0), 1);
  for (const { y, status } of curves) {
    for (const value of y) {
      // Uma curva que explode não pode esconder as demais.
      if (status === "DIVERGED" && Math.abs(value) > 3 * reference) continue;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
  }
  const margin = (high - low || 1) * 0.08;
  return [low < 0 ? low - margin : low, high + margin];
}

const isAutonomous = (equation: ParsedEquation) =>
  !new RegExp(`\\b${equation.independent_var}\\b`).test(equation.rhs_expression);

/** Solução exata, só enquanto vale para o valor inicial escolhido; depois disso, `NaN`. */
function analyticSolution(
  equation: ParsedEquation,
  f: RhsFunction,
  { values, y0, tMax }: Inputs,
): ((t: number) => number) | null {
  if (equation.analytic_closed_form === null) return null;
  const { independent_var: t, dependent_var: y } = equation;
  const bound = compileExpression(equation.analytic_closed_form, t, y).bind({
    ...values,
    [`${y}0`]: y0,
  });
  const solution = (time: number) => bound(time, 0);
  // Descarta parâmetros fora do domínio da fórmula (K = 0, raízes iguais, ...).
  if (!(Math.abs(solution(0) - y0) <= 1e-6 * Math.max(1, Math.abs(y0)))) return null;
  const end = validUntil(solution, f, tMax);
  return end > 0 ? (time) => (time <= end ? solution(time) : NaN) : null;
}

/** Faixa simétrica em torno do que o movimento percorre, sem esconder a curva exata. */
function spread(values: number[], fallback: number): [number, number] {
  const low = values.reduce((a, b) => Math.min(a, b), Infinity);
  const high = values.reduce((a, b) => Math.max(a, b), -Infinity);
  const margin = (high - low || Math.abs(fallback) || 1) * 0.1;
  return [low - margin, high + margin];
}

function runMotion(equation: ParsedEquation, inputs: Inputs): MotionSimulation {
  const { values, y0, v0 = 0, dt, tMax } = inputs;
  const { independent_var: t, dependent_var: y } = equation;
  const f = compileExpression(equation.rhs_expression, t, y, rateName(equation)).bind(values);
  const problem = { f, y0, v0, dt, tMax };
  const rk4 = motionByRk4(problem);
  const euler = motionByEuler(problem);
  const linear = solveLinear(f, y0, v0);
  const analytic =
    linear && sampleFunction(linear.solution, { dt: tMax / ANALYTIC_POINTS, tMax });
  // O Euler costuma explodir em oscilações: ele não define a escala.
  const [yMin, yMax] = spread([...rk4.y, ...(analytic?.y ?? [])], y0);
  const speeds = spread(rk4.v, v0);
  const bounds = { tMin: 0, tMax, yMin, yMax };
  const dependsOnTime = [0.3, 1.7, 4.1].some((time) => f(time, 1, 1) !== f(0, 1, 1));
  let index = 0;
  return {
    kind: "motion",
    rk4,
    euler,
    linear,
    analytic,
    errors: linear && {
      rk4: errorMetrics(rk4, linear.solution),
      euler: errorMetrics(euler, linear.solution),
    },
    gap: errorMetrics(euler, () => rk4.y[index++] ?? NaN),
    bounds,
    speeds,
    flow: dependsOnTime ? [] : phaseFlow(f, [yMin, yMax], speeds),
  };
}

/** Setas do plano de fase: para onde vai cada par de posição e velocidade. */
function phaseFlow(
  f: ReturnType<ReturnType<typeof compileExpression>["bind"]>,
  [yMin, yMax]: [number, number],
  [vMin, vMax]: [number, number],
): FieldSegment[] {
  const columns = 18;
  const rows = 14;
  const [width, height] = [(yMax - yMin) / columns, (vMax - vMin) / rows];
  const segments: FieldSegment[] = [];
  for (let i = 0; i < columns; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const y = yMin + (i + 0.5) * width;
      const v = vMin + (j + 0.5) * height;
      const [dy, dv] = [v / width, f(0, y, v) / height];
      const size = Math.hypot(dy, dv);
      if (!(size > 0) || !Number.isFinite(size)) continue;
      const reach = 0.36 / size;
      segments.push({ t: y, y: v, dt: dy * reach * width, dy: dv * reach * height, slope: dv / dy });
    }
  }
  return segments;
}

function run(equation: ParsedEquation, inputs: Inputs): Simulation {
  if (equation.equation_type === "ODE_2ND") return runMotion(equation, inputs);
  const { values, y0, dt, tMax } = inputs;
  const f = compileExpression(
    equation.rhs_expression,
    equation.independent_var,
    equation.dependent_var,
  ).bind(values);

  if (equation.equation_type === "EXPLICIT_FN") {
    const curve = sampleFunction((t) => f(t, 0), { dt: tMax / ANALYTIC_POINTS, tMax });
    if (curve.y.length === 0) throw new RangeError("A função não está definida em t = 0.");
    const [yMin, yMax] = verticalBounds([curve], curve.y[0] ?? 0, undefined);
    return { kind: "explicit", curve, bounds: { tMin: 0, tMax, yMin, yMax } };
  }

  const problem = { f, y0, dt, tMax };
  const rk4 = integrateRk4(problem);
  const euler = integrateEuler(problem);
  const exact = analyticSolution(equation, f, inputs);
  const analytic = exact && sampleFunction(exact, { dt: tMax / ANALYTIC_POINTS, tMax });
  const curves = analytic ? [rk4, euler, analytic] : [rk4, euler];
  const [yMin, yMax] = verticalBounds(curves, y0, values["K"]);
  const bounds = { tMin: 0, tMax, yMin, yMax };

  let index = 0;
  return {
    kind: "ode",
    rk4,
    euler,
    analytic,
    errors: exact && { rk4: errorMetrics(rk4, exact), euler: errorMetrics(euler, exact) },
    // As duas trajetórias usam a mesma malha, então os índices coincidem.
    gap: errorMetrics(euler, () => rk4.y[index++] ?? NaN),
    phase: isAutonomous(equation) ? analyzePhase((y) => f(0, y), yMin, yMax) : null,
    constants: isAutonomous(equation) ? [] : constantSolutions(f, yMin, yMax),
    field: directionField(f, bounds),
    bounds,
  };
}

export function simulate(equation: ParsedEquation, inputs: Inputs): SimulationResult {
  try {
    return { ok: true, data: run(equation, inputs) };
  } catch (error) {
    if (error instanceof RangeError || error instanceof ExpressionError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }
}
