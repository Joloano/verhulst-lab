import type { ParsedEquation } from "../api/math";
import { compileExpression, type RhsFunction } from "../engine/evaluator";
import { formatList, formatNumber } from "../format";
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
  if (Math.abs(value + step.answer) <= step.tolerance) {
    return { correct: false, feedback: "Confira o sinal." };
  }
  return {
    correct: false,
    feedback:
      value > step.answer
        ? "É menos que isso. Reveja a conta."
        : "É mais que isso. Reveja a conta.",
  };
}

/** Um estado em que as equações são comparadas: instante, valor da função e velocidade. */
interface Probe {
  t: number;
  y: number;
  v: number;
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

function probesOf({ type, probes }: EquationStep): { shown: Probe[]; all: Probe[] } {
  const at = (value: number, v = 0): Probe =>
    type === "EXPLICIT_FN" ? { t: value, y: 0, v } : { t: 0, y: value, v };
  // Em segunda ordem, a aceleração também pode depender da velocidade.
  const rates = type === "ODE_2ND" ? [0, 1, -0.6] : [0];
  const shown = rates.flatMap((v) => probes.map((value) => at(value, v)));
  // Pontos quebrados evitam coincidências entre expressões diferentes.
  const size = Math.max(...probes.map(Math.abs));
  const broken = [0.037, 0.273, 0.819].map((part) => at(part * size, rates.at(-1)));
  return { shown, all: [...shown, ...broken] };
}

/** Em uma fórmula, a vírgula solta ganharia um espaço depois dela. */
const inMath = (value: number) => formatNumber(value).replace(",", "{,}");

/** Compara pelo comportamento, não pela escrita: qualquer forma equivalente é aceita. */
export function checkEquation(step: EquationStep, parsed: ParsedEquation): Verdict {
  const no = (feedback: string): Verdict => ({ correct: false, feedback });
  const { type, unknown: y } = step;
  if (parsed.equation_type !== type) {
    const expectedForm = {
      ODE_1ST: `Comece por $d${y}/dt$: queremos a regra do **ritmo**.`,
      ODE_2ND: `Use a aceleração, $${y}''$: queremos a regra que ela segue.`,
      EXPLICIT_FN: `Agora queremos a função: comece por $${y}(t)=$, sem derivada.`,
    };
    return no(expectedForm[type]);
  }
  if (parsed.dependent_var !== y) return no(`Use $${y}$ para o que muda com o tempo.`);
  const strange = parsed.detected_parameters.find(({ name }) => !(name in step.values));
  if (strange) {
    const letters = [type === "EXPLICIT_FN" ? "t" : y, ...Object.keys(step.values)];
    const allowed = formatList(letters.map((name) => `$${name}$`));
    return no(`Não sei o que é $${strange.name}$ neste problema. Use ${allowed}.`);
  }
  const bind = (expression: string) =>
    compileExpression(expression, "t", y, `${y}_dot`).bind(step.values);
  const { shown, all } = probesOf(step);
  const agrees = (f: RhsFunction, g: RhsFunction) =>
    all.every((at) => close(f(at.t, at.y, at.v), g(at.t, at.y, at.v)));

  const f = bind(parsed.rhs_expression);
  const expected = bind(step.expected);
  if (agrees(f, expected)) return { correct: true, feedback: "Isso!" };
  const known = step.mistakes?.find(({ expression }) => agrees(f, bind(expression)));
  if (known) return no(known.feedback);

  // Sem erro previsto, mostra um caso concreto em que a equação falha.
  for (const at of shown) {
    const [got, want] = [f(at.t, at.y, at.v), expected(at.t, at.y, at.v)];
    if (close(got, want)) continue;
    const where = {
      ODE_1ST: `$${y}=${inMath(at.y)}$`,
      ODE_2ND: `$${y}=${inMath(at.y)}$ e $${y}'=${inMath(at.v)}$`,
      EXPLICIT_FN: `$t=${inMath(at.t)}$`,
    };
    const result = Number.isFinite(got) ? `dá ${formatNumber(got)}` : "não tem valor";
    return no(`Teste em ${where[type]}: a sua ${result}, e deveria dar ${formatNumber(want)}.`);
  }
  return no(`Ainda não é equivalente. Teste com alguns valores de $${y}$.`);
}
