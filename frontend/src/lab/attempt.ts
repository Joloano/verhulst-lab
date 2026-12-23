/** Avalia o que o aluno escreveu contra a equação do Estúdio, com os valores dos controles. */
import type { ParsedEquation } from "../api/math";
import { compileExpression, ExpressionError } from "../engine/evaluator";
import { sampleFunction, type Trajectory } from "../engine/integrators";
import { sameRate, satisfiesEquation } from "../engine/verify";
import { formatNumber } from "../format";
import type { FieldBounds } from "../engine/directionField";
import type { LabSnapshot } from "./snapshot";

export interface Verdict {
  status: "correct" | "partial" | "wrong" | "unsupported";
  title: string;
  detail: string;
  /** Curva da solução escrita, para comparar no gráfico. */
  curve: Trajectory | null;
}

export type AttemptInputs = Pick<LabSnapshot, "values" | "y0" | "tMax">;

/** Valores de teste para constantes livres, como o A de uma solução geral. */
const TRIALS = [0.7, 1.9, 3.3];
const CURVE_POINTS = 400;
/** Aceita o arredondamento de quem calcula a constante à mão. */
const START_TOLERANCE = 1e-3;

const unsupported = (detail: string): Verdict => ({
  status: "unsupported",
  title: "Este passo não dá para conferir",
  detail,
  curve: null,
});

export const checkableHint = ({ dependent_var: y, independent_var: t }: ParsedEquation) =>
  `Dá para conferir a solução final, escrita como ${y}(${t}) = …, ou uma equação para d${y}/d${t}.`;

function check(
  equation: ParsedEquation,
  written: ParsedEquation,
  { values, y0, tMax }: AttemptInputs,
  bounds: FieldBounds,
): Verdict {
  const { dependent_var: y, independent_var: t } = equation;
  const f = compileExpression(equation.rhs_expression, t, y).bind(values);
  if (written.dependent_var !== y) {
    return unsupported(`A equação é sobre ${y}, e aqui você escreveu ${written.dependent_var}.`);
  }
  // Nomes que valem o valor inicial.
  const known: Record<string, number> = { ...values, [`${y}0`]: y0, [`${y}_0`]: y0 };
  const expression = compileExpression(written.rhs_expression, t, y);
  const free = expression.parameters.filter((name) => !Object.hasOwn(known, name));

  if (written.equation_type === "ODE_1ST") {
    if (free.length > 0) {
      return unsupported(`${free.join(", ")} não aparece na equação do modelo.`);
    }
    return sameRate(f, expression.bind(known), bounds)
      ? {
          status: "correct",
          title: "Equivale à equação do modelo",
          detail: `Agora falta a solução, escrita como ${y}(${t}) = … em outro passo.`,
          curve: null,
        }
      : {
          status: "wrong",
          title: "Não equivale à equação do modelo",
          detail: "Para os valores atuais, os dois lados direitos dão resultados diferentes.",
          curve: null,
        };
  }

  if (free.length > 0) {
    const names = free.join(", ");
    const general = TRIALS.every((trial) => {
      const constants = Object.fromEntries(free.map((name, i) => [name, trial + i / 10]));
      const solution = expression.bind({ ...known, ...constants });
      return satisfiesEquation((time) => solution(time, 0), f, tMax).ok;
    });
    return general
      ? {
          status: "partial",
          title: "Solução geral correta",
          detail: `Falta encontrar ${names} usando ${y}(0) = ${formatNumber(y0)}.`,
          curve: null,
        }
      : {
          status: "wrong",
          title: "Ainda não satisfaz a equação",
          detail: `Testei alguns valores para ${names}, e a derivada não bate. Reveja a integração.`,
          curve: null,
        };
  }

  const bound = expression.bind(known);
  const solution = (time: number) => bound(time, 0);
  const curve = sampleFunction(solution, { dt: tMax / CURVE_POINTS, tMax });
  const start = solution(0);
  const starts = Math.abs(start - y0) <= START_TOLERANCE * Math.max(1, Math.abs(y0));
  const { ok, mismatch, undefinedAt } = satisfiesEquation(solution, f, tMax);
  const initial = `${y}(0) = ${formatNumber(y0)}`;
  if (ok && starts) {
    return {
      status: "correct",
      title: "Solução correta",
      detail: `Satisfaz a equação e a condição inicial ${initial}, para os valores atuais.`,
      curve,
    };
  }
  if (ok) {
    return {
      status: "partial",
      title: "Satisfaz a equação, mas começa no lugar errado",
      detail: `Sua curva começa em ${formatNumber(start)}, e deveria começar em ${formatNumber(y0)}. Reveja a constante.`,
      curve,
    };
  }
  const begins = starts ? ` O começo está certo: ${initial}.` : "";
  if (mismatch) {
    const { t: time, slope, expected } = mismatch;
    return {
      status: "wrong",
      title: "Ainda não satisfaz a equação",
      detail:
        `Em ${t} = ${formatNumber(time)}, sua curva varia ${formatNumber(slope)} por unidade de ${t}, ` +
        `e a equação pede ${formatNumber(expected)}.${begins}`,
      curve,
    };
  }
  return {
    status: "wrong",
    title: "A função não existe em todo o intervalo",
    detail: `Ela deixa de ter valor perto de ${t} = ${formatNumber(undefinedAt ?? 0)}.`,
    curve,
  };
}

export function evaluateAttempt(
  equation: ParsedEquation,
  written: ParsedEquation,
  inputs: AttemptInputs,
  bounds: FieldBounds,
): Verdict {
  try {
    return check(equation, written, inputs, bounds);
  } catch (error) {
    if (error instanceof ExpressionError || error instanceof RangeError) {
      return unsupported(error.message);
    }
    throw error;
  }
}
