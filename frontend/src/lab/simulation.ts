import { expressionsOf, type ParsedEquation, rateName } from "../api/math";
import { directionField, type FieldBounds, type FieldSegment } from "../engine/directionField";
import { compileExpression, ExpressionError, type RhsFunction } from "../engine/evaluator";
import {
  errorMetrics,
  type ErrorMetrics,
  integrateEuler,
  integrateRk4,
  rk4Step,
  sampleFunction,
  timeOfZero,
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
import {
  pairByEuler,
  pairByRk4,
  type PairTrajectory,
  type PlaneEquilibrium,
  planeEquilibria,
} from "../engine/system";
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
  /** Quando a população acaba. Daí em diante, a conta segue, mas o modelo não vale. */
  extinction: number | null;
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

/** Duas funções acopladas: as curvas no tempo e a órbita no plano de fase. */
export interface SystemSimulation {
  kind: "system";
  rk4: PairTrajectory;
  euler: PairTrajectory;
  /** Distância entre Euler e RK4, na primeira e na segunda função. */
  gap: [ErrorMetrics | null, ErrorMetrics | null];
  bounds: FieldBounds;
  /** Faixas das duas funções, no plano de fase. */
  spans: [Span, Span];
  flow: FieldSegment[];
  /** `null` se o sistema depende do tempo. */
  equilibria: PlaneEquilibrium[] | null;
  /** Como `x' = ax + by`: o que acontece em volta da origem decide tudo. */
  isLinear: boolean;
}

export type Simulation = OdeSimulation | MotionSimulation | SystemSimulation | ExplicitSimulation;

/** Onde conferir uma conta: a faixa da função e, em um sistema, também a da segunda. */
export function regionOf(sim: Exclude<Simulation, ExplicitSimulation>): [FieldBounds, Span?] {
  if (sim.kind !== "system") return [sim.bounds];
  const [[yMin, yMax], span] = sim.spans;
  return [{ ...sim.bounds, yMin, yMax }, span];
}
export type SimulationResult = { ok: true; data: Simulation } | { ok: false; error: string };

type Inputs = Pick<LabSnapshot, "values" | "y0" | "dt" | "tMax"> & { v0?: number };
type Span = [number, number];

/** Pontos da curva analítica, independentes do `dt` numérico. */
const ANALYTIC_POINTS = CHECKED_STEPS;
/** Letras de população nos modelos do sistema. Outras grandezas podem mesmo ser negativas. */
const POPULATIONS = ["P", "N"];
/** De uma população que acaba, só se vê por onde a curva sai: esta parte do que há acima de zero. */
const BELOW_ZERO = 0.3;

function verticalBounds(
  curves: Trajectory[],
  y0: number,
  capacity: number | undefined,
  isExtinct = false,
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
  if (isExtinct) return [-BELOW_ZERO * high, high * 1.08];
  const margin = (high - low || 1) * 0.08;
  return [low < 0 ? low - margin : low, high + margin];
}

const isAutonomous = (equation: ParsedEquation) =>
  !new RegExp(`\\b${equation.independent_var}\\b`).test(expressionsOf(equation));

/**
 * Se `f` muda com t para os valores atuais: uma força de amplitude zero não conta.
 * Um degrau conta sempre, porque pode ligar e desligar entre dois instantes da amostra.
 */
const dependsOnTime = (equation: ParsedEquation, f: RhsFunction, tMax: number) =>
  !isAutonomous(equation) &&
  (/\bstep\b/.test(expressionsOf(equation)) ||
    Array.from({ length: 40 }, (_, i) => ((i + 1) * tMax) / 40.3).some(
      (t) => f(t, 1, 1) !== f(0, 1, 1),
    ));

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
  const isForced = dependsOnTime(equation, f, tMax);
  const linear = isForced ? null : solveLinear(f, y0, v0);
  const analytic =
    linear && sampleFunction(linear.solution, { dt: tMax / ANALYTIC_POINTS, tMax });
  // O Euler costuma explodir em oscilações: ele não define a escala.
  const [yMin, yMax] = spread([...rk4.y, ...(analytic?.y ?? [])], y0);
  const speeds = spread(rk4.v, v0);
  const bounds = { tMin: 0, tMax, yMin, yMax };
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
    flow: isForced ? [] : phaseFlow((_t, _y, v = 0) => v, f, [yMin, yMax], speeds),
  };
}

/** Setas do plano de fase: para onde vai cada par de valores. */
function phaseFlow(
  f: RhsFunction,
  g: RhsFunction,
  [yMin, yMax]: Span,
  [vMin, vMax]: Span,
): FieldSegment[] {
  const columns = 18;
  const rows = 14;
  const [width, height] = [(yMax - yMin) / columns, (vMax - vMin) / rows];
  const segments: FieldSegment[] = [];
  for (let i = 0; i < columns; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const y = yMin + (i + 0.5) * width;
      const v = vMin + (j + 0.5) * height;
      const [dy, dv] = [f(0, y, v) / width, g(0, y, v) / height];
      const size = Math.hypot(dy, dv);
      if (!(size > 0) || !Number.isFinite(size)) continue;
      const reach = 0.36 / size;
      segments.push({ t: y, y: v, dt: dy * reach * width, dy: dv * reach * height, slope: dv / dy });
    }
  }
  return segments;
}

/** Se a taxa é da forma ax + by, com a e b fixos. */
const isLinearIn = (f: RhsFunction) => {
  const [a, b] = [f(0, 1, 0), f(0, 0, 1)];
  const probes = [[0, 0], [2, -3], [-1.7, 0.6], [13, 7]] as const;
  return probes.every(
    ([x, y]) => Math.abs(f(0, x, y) - (a * x + b * y)) <= 1e-9 * (Math.abs(a) + Math.abs(b)) * 13,
  );
};

/** Faixa do plano de fase. Uma função que não fica negativa mostra o eixo, onde ela se anula. */
function planeSpan(values: number[], start: number): Span {
  const [low, high] = spread(values, start);
  return values.every((value) => value >= 0) ? [0, high] : [low, high];
}

function runSystem(
  equation: ParsedEquation,
  second: NonNullable<ParsedEquation["second"]>,
  inputs: Inputs,
): SystemSimulation {
  const { values, y0, v0 = 0, dt, tMax } = inputs;
  const { independent_var: t, dependent_var: x, rhs_expression } = equation;
  const { dependent_var: y } = second;
  const f = compileExpression(rhs_expression, t, x, y).bind(values);
  const g = compileExpression(second.rhs_expression, t, x, y).bind(values);
  const problem = { f, g, start: [y0, v0], dt, tMax } as const;
  const rk4 = pairByRk4(problem);
  const euler = pairByEuler(problem);
  const isFixed = ![f, g].some((rate) => dependsOnTime(equation, rate, tMax));
  const isLinear = isFixed && isLinearIn(f) && isLinearIn(g);
  // Uma órbita que foge não pode esconder o começo dela nem os equilíbrios.
  const limit = rk4.status === "OK" ? Infinity : 5 * Math.max(Math.abs(y0), Math.abs(v0), 1);
  const [xs, ys] = [rk4.y, rk4.v].map((path) => path.filter((value) => Math.abs(value) <= limit));
  const [yMin, yMax] = planeSpan([...(xs ?? []), ...(ys ?? [])], y0);
  const spanOf = (path: number[] = [], start: number): Span => {
    if (!isLinear) return planeSpan(path, start);
    // Em volta da origem, veem-se a sela, o nó, o foco ou o centro por inteiro.
    const reach = 1.1 * path.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
    return reach > 0 ? [-reach, reach] : [-1, 1];
  };
  const spans: [Span, Span] = [spanOf(xs, y0), spanOf(ys, v0)];
  const gapOf = (key: "y" | "v") => {
    let index = 0;
    const numeric = { ...euler, y: euler[key] };
    return errorMetrics(numeric, () => rk4[key][index++] ?? NaN);
  };
  return {
    kind: "system",
    rk4,
    euler,
    gap: [gapOf("y"), gapOf("v")],
    bounds: { tMin: 0, tMax, yMin, yMax },
    spans,
    flow: isFixed ? phaseFlow(f, g, ...spans) : [],
    equilibria: isFixed
      ? planeEquilibria((a, b) => f(0, a, b), (a, b) => g(0, a, b), ...spans)
      : null,
    isLinear,
  };
}

function run(equation: ParsedEquation, inputs: Inputs): Simulation {
  if (equation.equation_type === "ODE_2ND") return runMotion(equation, inputs);
  if (equation.second) return runSystem(equation, equation.second, inputs);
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
  // Pela solução exata ou em passos curtos: com um `dt` grande, só o erro já deixaria P negativa.
  const extinction = POPULATIONS.includes(equation.dependent_var)
    ? timeOfZero(
        analytic ?? integrateRk4({ ...problem, dt: Math.min(dt, tMax / CHECKED_STEPS) }),
        (time, from) => (exact ? exact(time) : rk4Step(f, from.t, from.y, time - from.t)),
      )
    : null;
  const [yMin, yMax] = verticalBounds(curves, y0, values["K"], extinction !== null);
  const bounds = { tMin: 0, tMax, yMin, yMax };

  // Depois que a população acaba, a distância entre as curvas não quer dizer nada.
  const compare = (numeric: Trajectory, reference: (time: number) => number) =>
    errorMetrics(numeric, (time) => (time > (extinction ?? Infinity) ? NaN : reference(time)));
  let index = 0;
  return {
    kind: "ode",
    rk4,
    euler,
    analytic,
    errors: exact && { rk4: compare(rk4, exact), euler: compare(euler, exact) },
    // As duas trajetórias usam a mesma malha, então os índices coincidem.
    gap: compare(euler, () => rk4.y[index++] ?? NaN),
    phase: isAutonomous(equation) ? analyzePhase((y) => f(0, y), yMin, yMax) : null,
    constants: isAutonomous(equation) ? [] : constantSolutions(f, yMin, yMax),
    field: directionField(f, bounds),
    bounds,
    extinction,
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
