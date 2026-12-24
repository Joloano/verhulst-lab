/** Confere uma fórmula para os coeficientes de Fourier contra a integral de f(x). */
import type { ParsedEquality } from "../api/math";
import { compileExpression, ExpressionError, type RhsFunction } from "../engine/evaluator";
import { formatNumber } from "../format";
import { inChain, unsupported, type Verdict, verdict } from "./verdict";

/** Harmônicos comparados. */
const CHECKED = 12;
/** Diferença aceita, em relação ao maior coeficiente: cobre números arredondados na fórmula. */
const TOLERANCE = 5e-3;

export const COEFFICIENT_HINT =
  "Dá para conferir a fórmula dos coeficientes, escrita como b_n = …, com as letras dos controles.";

interface Series {
  coefs: readonly number[];
  /** Índice do primeiro coeficiente: 1 nos senos e 0 nos cossenos. */
  first: 0 | 1;
  /** Letras dos controles, como L e A. */
  values: Readonly<Record<string, number>>;
}

/** Compara a fórmula escrita com os coeficientes calculados numericamente. */
export function checkCoefficients(written: readonly ParsedEquality[], series: Series): Verdict {
  const [first] = written[0]?.relation?.left ?? [];
  const index = /^[A-Za-z]_([a-z])$/.exec(first?.expression ?? "")?.[1];
  // Em b_n = … = …, cada forma é comparada.
  return inChain(
    written.map(({ relation }) => {
      const [formula, ...others] = relation?.right ?? [];
      return index && formula?.kind === "value" && others.length === 0
        ? checkFormula(formula.expression, index, series)
        : unsupported(COEFFICIENT_HINT);
    }),
  );
}

function checkFormula(
  expression: string,
  index: string,
  { coefs, first, values }: Series,
): Verdict {
  let formula: RhsFunction;
  try {
    formula = compileExpression(expression, index, "#").bind(values);
  } catch (error) {
    if (!(error instanceof ExpressionError)) throw error;
    return unsupported(`${error.message}. ${COEFFICIENT_HINT}`);
  }
  // A fórmula geral pode não valer para n = 0, que costuma ser calculado à parte.
  const expected = coefs.slice(1 - first, CHECKED + 1 - first);
  const largest = coefs.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
  const wrong = expected.findIndex(
    (value, i) => !(Math.abs(formula(i + 1, 0) - value) <= TOLERANCE * largest),
  );
  if (wrong !== -1) {
    return verdict(
      "wrong",
      "Os coeficientes não conferem",
      `Para ${index} = ${wrong + 1}, a sua fórmula dá ${formatNumber(formula(wrong + 1, 0))}, e a integral de f(x) dá ${formatNumber(expected[wrong] ?? NaN)}.`,
    );
  }
  const mean =
    first === 0 ? ` O de ${index} = 0 é a média de f(x): ${formatNumber(coefs[0] ?? NaN)}.` : "";
  return verdict(
    "correct",
    "Coeficientes corretos",
    `Batem com a integral de f(x) para ${index} de 1 a ${expected.length}, com os valores atuais.${mean}`,
  );
}
