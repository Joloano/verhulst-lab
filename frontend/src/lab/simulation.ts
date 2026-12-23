import type { ParsedEquation } from "../api/math";
import { directionField, type FieldBounds, type FieldSegment } from "../engine/directionField";
import { compileExpression, ExpressionError } from "../engine/evaluator";
import {
  errorMetrics,
  type ErrorMetrics,
  integrateEuler,
  integrateRk4,
  sampleFunction,
  type Trajectory,
} from "../engine/integrators";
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

export type Simulation = OdeSimulation | ExplicitSimulation;
export type SimulationResult = { ok: true; data: Simulation } | { ok: false; error: string };

type Inputs = Pick<LabSnapshot, "values" | "y0" | "dt" | "tMax">;

/** Pontos da curva analítica, independentes do `dt` numérico. */
const ANALYTIC_POINTS = 400;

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

function analyticSolution(
  equation: ParsedEquation,
  { values, y0 }: Inputs,
): ((t: number) => number) | null {
  if (equation.analytic_closed_form === null) return null;
  const { independent_var: t, dependent_var: y } = equation;
  const solution = compileExpression(equation.analytic_closed_form, t, y).bind({
    ...values,
    [`${y}0`]: y0,
  });
  // As fórmulas de população dividem por P0 e só valem para P0 > 0; as lineares, para qualquer um.
  const needsPositive = new RegExp(`/ ${y}0\\b|ln\\(`).test(equation.analytic_closed_form);
  if (needsPositive && !(y0 > 0)) return null;
  // Descarta parâmetros fora do domínio da fórmula (K <= 0, raízes iguais, ...).
  const start = solution(0, 0);
  if (!(Math.abs(start - y0) <= 1e-6 * Math.max(1, Math.abs(y0)))) return null;
  return (time) => solution(time, 0);
}

function run(equation: ParsedEquation, inputs: Inputs): Simulation {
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
  const exact = analyticSolution(equation, inputs);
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
