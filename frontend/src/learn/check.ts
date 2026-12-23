import type { ParsedEquation } from "../api/math";
import { compileExpression, type RhsFunction } from "../engine/evaluator";
import {
  errorMetrics,
  integrateEuler,
  integrateRk4,
  logisticSolution,
} from "../engine/integrators";
import { formatNumber } from "../format";
import { LAKE, YEAST } from "./content";
import type { EquationStep, NumberStep } from "./types";

export interface Verdict {
  correct: boolean;
  feedback: string;
}

/** Aceita vírgula ou ponto decimal e frações simples, como `25/2`. */
export function parseNumber(text: string): number | null {
  const parts = text.trim().replaceAll(",", ".").split("/");
  if (parts.length > 2) return null;
  const values = parts.map((part) =>
    /^\s*[-−]?\d+(\.\d+)?\s*$/.test(part) ? Number(part.replace("−", "-")) : NaN,
  );
  const [top = NaN, bottom = 1] = values;
  const value = top / bottom;
  return Number.isFinite(value) ? value : null;
}

export function checkNumber(step: NumberStep, value: number): Verdict {
  if (Math.abs(value - step.answer) <= step.tolerance) return { correct: true, feedback: "Isso!" };
  const known = step.mistakes?.find(
    (mistake) => Math.abs(value - mistake.value) <= Math.max(1e-9, Math.abs(mistake.value) * 0.005),
  );
  if (known) return { correct: false, feedback: known.feedback };
  if (value === -step.answer) return { correct: false, feedback: "Confira o sinal." };
  return {
    correct: false,
    feedback:
      value > step.answer
        ? "É menos que isso. Reveja a conta."
        : "É mais que isso. Reveja a conta.",
  };
}

/** Pontos de teste com significado na história: lago vazio, começo, meio, cheio e lotado. */
const PROBES = [0, 10, 50, 100, 120];

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

function agrees(f: RhsFunction, g: RhsFunction, explicit: boolean): boolean {
  // Pontos quebrados evitam coincidências entre expressões diferentes.
  const points = [...PROBES, 3.7, 27.3, 81.9];
  return points.every((p) => {
    const x = explicit ? p / 10 : 0;
    const y = explicit ? 0 : p;
    return close(f(x, y), g(x, y));
  });
}

/** Compara pelo comportamento, não pela escrita: qualquer forma equivalente é aceita. */
export function checkEquation(step: EquationStep, parsed: ParsedEquation): Verdict {
  const no = (feedback: string): Verdict => ({ correct: false, feedback });
  if (parsed.equation_type !== step.type) {
    return no(
      step.type === "ODE_1ST"
        ? "Comece por $dP/dt$: queremos a regra do **ritmo**."
        : "Agora queremos a função: comece por $P(t)=$, sem derivada.",
    );
  }
  if (parsed.dependent_var !== "P") return no("Use $P$ para a quantidade.");
  const compile = (expression: string) => compileExpression(expression, "t", "P");
  const unknown = parsed.detected_parameters.find(({ name }) => !(name in step.values));
  if (unknown) {
    const letters = Object.keys(step.values).map((name) => `$${name}$`);
    return no(
      `Não sei o que é $${unknown.name}$ neste problema. Use $P$${step.type === "EXPLICIT_FN" ? ", $t$" : ""} e ${letters.join(", ")}.`,
    );
  }
  const f = compile(parsed.rhs_expression).bind(step.values);
  const expected = compile(step.expected).bind(step.values);
  const explicit = step.type === "EXPLICIT_FN";
  if (agrees(f, expected, explicit)) return { correct: true, feedback: "Isso!" };
  const known = step.mistakes?.find(({ expression }) =>
    agrees(f, compile(expression).bind(step.values), explicit),
  );
  if (known) return no(known.feedback);

  // Sem erro previsto, mostra um caso concreto em que a equação falha.
  for (const probe of PROBES) {
    const [x, y] = explicit ? [probe / 10, 0] : [0, probe];
    const [got, want] = [f(x, y), expected(x, y)];
    if (close(got, want)) continue;
    const where = explicit ? `$t=${formatNumber(x)}$` : `$P=${probe}$`;
    const result = Number.isFinite(got) ? `dá ${formatNumber(got)}` : "não tem valor";
    return no(`Teste em ${where}: a sua ${result}, e deveria dar ${formatNumber(want)}.`);
  }
  return no("Ainda não é equivalente. Teste com alguns valores de $P$.");
}

export const FIT_LIMIT = 12;

/** Raiz do erro quadrático médio entre a logística e os dados da levedura. */
export function yeastError(r: number, K: number): number {
  const curve = logisticSolution(r, K, YEAST[0]);
  return Math.sqrt(YEAST.reduce((sum, y, t) => sum + (curve(t) - y) ** 2, 0) / YEAST.length);
}

export const CRITICAL_HARVEST = (LAKE.r * LAKE.K) / 4;

export function harvestTrajectory(h: number) {
  const f = (_t: number, P: number) => LAKE.r * P * (1 - P / LAKE.K) - h;
  const { t, y } = integrateRk4({ f, y0: LAKE.K, dt: 0.05, tMax: 100 });
  // Depois de zerar não há mais o que pescar: a curva para no zero.
  const end = y.findIndex((P) => P <= 0);
  return end === -1
    ? { t, y, collapsed: false }
    : { t: [...t.slice(0, end + 1), 100], y: [...y.slice(0, end), 0, 0], collapsed: true };
}

/** A maior cota segura é 12,5; o controle anda de 0,5 em 0,5. */
export function checkHarvest(h: number): Verdict {
  if (h === CRITICAL_HARVEST) return { correct: true, feedback: "Isso! É o limite exato." };
  return {
    correct: false,
    feedback:
      h > CRITICAL_HARVEST
        ? "Com essa cota o lago acaba. Reduza."
        : "Com essa cota o lago se mantém, mas dá para retirar mais. Continue aumentando.",
  };
}

const lakeRate = (_t: number, P: number) => LAKE.r * P * (1 - P / LAKE.K);
export const lakeSolution = logisticSolution(LAKE.r, LAKE.K, LAKE.P0);
export const eulerTrajectory = (dt: number) =>
  integrateEuler({ f: lakeRate, y0: LAKE.P0, dt, tMax: 60 });

export function eulerError(dt: number): number {
  return errorMetrics(eulerTrajectory(dt), lakeSolution)?.max ?? NaN;
}

export function checkEuler(dt: number): Verdict {
  if (LAKE.r * dt > 2) return { correct: true, feedback: "Isso! Euler não se acomoda mais." };
  return {
    correct: false,
    feedback:
      LAKE.r * dt > 1
        ? "Ele já ultrapassa 100 mil, mas ainda se acomoda. Aumente mais."
        : "Euler ainda acompanha bem a solução exata. Aumente o passo.",
  };
}
