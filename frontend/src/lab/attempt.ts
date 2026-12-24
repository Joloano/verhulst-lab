/** Avalia o que o aluno escreveu contra a equação do Estúdio, com os valores dos controles. */
import { type ParsedEquality, type ParsedEquation, rateName, type StepModel } from "../api/math";
import { compileExpression, ExpressionError } from "../engine/evaluator";
import { sampleFunction } from "../engine/integrators";
import {
  compare,
  initialRate,
  type Model,
  observe,
  roundingOf,
  type Sample,
  sameRate,
  sampleRate,
} from "../engine/verify";
import { formatNumber } from "../format";
import type { FieldBounds } from "../engine/directionField";
import { checkRelation, type Setting, settingOf } from "./relation";
import type { LabSnapshot } from "./snapshot";
import { EXACT, inChain, ROUNDED, unsupported, type Verdict } from "./verdict";

export type AttemptInputs = Pick<LabSnapshot, "values" | "y0" | "tMax"> & { v0?: number };

/** Valores de teste para constantes livres, como o A de uma solução geral. */
const TRIALS = [0.7, 1.9, 3.3];
const CURVE_POINTS = 400;

const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumSignificantDigits: 2 });

const largest = (values: readonly number[]) =>
  values.reduce((top, value) => Math.max(top, Math.abs(value)), 0);

/** O que dá para conferir na resolução de uma equação. */
export function checkableHint(model: StepModel): string {
  const { equation_type, dependent_var: y, independent_var: t, second } = model;
  if (second) {
    return (
      `Dá para conferir os equilíbrios, as integrais e relações entre ${y}, ${second.dependent_var} ` +
      `e ${t}, como a que não muda ao longo da órbita.`
    );
  }
  return (
    (equation_type === "ODE_2ND"
      ? `Dá para conferir integrais, relações entre ${y}, ${y}' e ${t}, como a da energia,`
      : `Dá para conferir a separação das variáveis, as integrais, relações entre ${y} e ${t}`) +
    ` e a solução ${y}(${t}).`
  );
}

/** As letras que têm valor: os controles e os nomes do valor inicial. */
function knownOf(equation: ParsedEquation, { values, y0, v0 = 0 }: AttemptInputs) {
  const { dependent_var: y, second } = equation;
  const known: Record<string, number> = { ...values, [`${y}0`]: y0, [`${y}_0`]: y0 };
  // A velocidade inicial, ou o início da segunda função de um sistema.
  const other = second?.dependent_var ?? (equation.equation_type === "ODE_2ND" ? "v" : null);
  return other === null ? known : { ...known, [`${other}0`]: v0, [`${other}_0`]: v0 };
}

function check(
  equation: ParsedEquation,
  written: ParsedEquation,
  inputs: AttemptInputs,
  bounds: FieldBounds,
): Verdict {
  const { values, y0, v0 = 0, tMax } = inputs;
  const { dependent_var: y, independent_var: t } = equation;
  if (written.dependent_var !== y) {
    return unsupported(`A equação é sobre ${y}, e aqui você escreveu ${written.dependent_var}.`);
  }
  const rate = rateName(equation);
  const f = compileExpression(equation.rhs_expression, t, y, rate).bind(values);
  const isMotion = equation.equation_type === "ODE_2ND";
  const model: Model = {
    expression: equation.rhs_expression, independent: t, dependent: y, rate, values,
  };
  /** 0 se `agrees` já aceita a equação; senão, o arredondamento que explica a diferença. */
  const distance = (samples: readonly Sample[], agrees: (g: typeof f) => boolean) =>
    agrees(f) ? 0 : roundingOf(model, samples, ROUNDED, agrees);
  const known = knownOf(equation, inputs);
  const expression = compileExpression(written.rhs_expression, t, y, rate);
  const free = expression.parameters.filter((name) => !Object.hasOwn(known, name));

  if (written.equation_type !== "EXPLICIT_FN") {
    if (written.equation_type !== equation.equation_type) {
      return unsupported("A ordem desta equação é diferente da ordem da equação do modelo.");
    }
    if (free.length > 0) {
      return unsupported(`${free.join(", ")} não aparece na equação do modelo.`);
    }
    const samples = sampleRate(expression.bind(known), bounds);
    const change = distance(samples, (g) => sameRate(samples, g));
    return change !== null
      ? {
          status: "correct",
          title: `Equivale à equação do modelo${change > 0 ? ", a menos de arredondamento" : ""}`,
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

  const order = isMotion ? 2 : 1;
  const conditions = `${y}(0) = ${formatNumber(y0)}${isMotion ? ` e ${y}'(0) = ${formatNumber(v0)}` : ""}`;
  if (free.length > 0) {
    const names = free.join(", ");
    const changes = TRIALS.map((trial) => {
      const constants = Object.fromEntries(free.map((name, i) => [name, trial + i / 10]));
      const solution = expression.bind({ ...known, ...constants });
      const seen = observe((time) => solution(time, 0), tMax, order);
      return distance(seen.samples, (g) => compare(seen, g).ok);
    });
    return changes.every((change) => change !== null)
      ? {
          status: "partial",
          title: `Solução geral correta${largest(changes) > 0 ? ", a menos de arredondamento" : ""}`,
          detail: `Falta encontrar ${names} usando ${conditions}.`,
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
  const seen = observe(solution, tMax, order);
  const change = distance(seen.samples, (g) => compare(seen, g).ok);
  const start = solution(0);
  // Partindo do zero, a escala é a da própria curva.
  const startGap = Math.abs(start - y0) / (Math.abs(y0) || largest(curve.y) || 1);
  const launch = initialRate(solution, tMax);
  const fastest = Math.max(Math.abs(v0), largest(seen.samples.map(({ v }) => v))) || 1;
  const launchGap = isMotion ? Math.abs(launch - v0) / fastest : 0;
  const starts = startGap <= ROUNDED;
  const initial = `${y}(0) = ${formatNumber(y0)}`;
  if (change !== null && !starts) {
    return {
      status: "partial",
      title: "Satisfaz a equação, mas começa no lugar errado",
      detail: `Sua curva começa em ${formatNumber(start)}, e deveria começar em ${formatNumber(y0)}. Reveja a constante.`,
      curve,
    };
  }
  if (change !== null && !(launchGap <= ROUNDED)) {
    return {
      status: "partial",
      title: "Satisfaz a equação, mas com outra velocidade inicial",
      detail: `Sua curva parte com ${y}'(0) = ${formatNumber(launch)}, e deveria partir com ${formatNumber(v0)}.`,
      curve,
    };
  }
  if (change !== null) {
    const met = `Satisfaz a equação e ${isMotion ? "as condições iniciais" : "a condição inicial"} ${conditions}`;
    return change === 0 && Math.max(startGap, launchGap) <= EXACT
      ? {
          status: "correct",
          title: "Solução correta",
          detail: `${met}, para os valores atuais.`,
          curve,
        }
      : {
          status: "correct",
          title: "Confere, a menos de arredondamento",
          detail: `${met}, com diferença de até ${percent.format(Math.max(change, startGap, launchGap))} nas constantes.`,
          curve,
        };
  }
  const begins = starts ? ` O começo está certo: ${initial}.` : "";
  const { mismatch } = compare(seen, f);
  if (mismatch) {
    const { t: time, slope, expected } = mismatch;
    return {
      status: "wrong",
      title: "Ainda não satisfaz a equação",
      detail:
        isMotion
          ? `Em ${t} = ${formatNumber(time)}, a segunda derivada da sua curva é ${formatNumber(slope)}, ` +
            `e a equação pede ${formatNumber(expected)}.${begins}`
          : `Em ${t} = ${formatNumber(time)}, sua curva varia ${formatNumber(slope)} por unidade de ${t}, ` +
            `e a equação pede ${formatNumber(expected)}.${begins}`,
      curve,
    };
  }
  return {
    status: "wrong",
    title: "A função não existe em todo o intervalo",
    detail: `Ela deixa de ter valor perto de ${t} = ${formatNumber(seen.undefinedAt ?? 0)}.`,
    curve,
  };
}

/** Confere cada igualdade de um passo e responde por ele. */
export function evaluateAttempt(
  equation: ParsedEquation,
  written: readonly ParsedEquality[],
  inputs: AttemptInputs,
  bounds: FieldBounds,
  span?: Setting["span"],
): Verdict {
  const setting = settingOf(equation, knownOf(equation, inputs), inputs, bounds, span);
  const verdicts = written.map(({ equation: other, relation }) => {
    try {
      if (other && !equation.second) return check(equation, other, inputs, bounds);
      return relation ? checkRelation(relation, setting) : unsupported(checkableHint(equation));
    } catch (error) {
      if (error instanceof ExpressionError || error instanceof RangeError) {
        return unsupported(error.message);
      }
      throw error;
    }
  });
  return inChain(verdicts);
}
