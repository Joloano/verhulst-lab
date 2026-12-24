import { expressionsOf, type ParsedEquation } from "../api/math";
import { PRESETS } from "./presets";

/** Significado dos parâmetros, só nos modelos conhecidos: em outra equação, `a` seria outra coisa. */
export const parameterMeaning = (equation: ParsedEquation, name: string): string | undefined =>
  PRESETS.find((preset) => preset.rhs === expressionsOf(equation))?.meanings[name];

/** Letras que os livros usam para funções. Fora daqui ficam as que também são constantes comuns. */
const FUNCTION_LETTERS = new Set(["x", "y", "z", "u", "v"]);
const EPIDEMIC = new Set(["S", "I", "R"]);

/**
 * A letra lida como constante que parece outra função, como o y de `dx/dt = ax - bxy` sozinha.
 * O gráfico a manteria fixa, e a pessoa não teria como perceber.
 */
export function forgottenFunction(equation: ParsedEquation): string | null {
  const { equation_type, dependent_var, detected_parameters } = equation;
  if (equation_type === "EXPLICIT_FN" || equation_type === "SYSTEM") return null;
  const family = EPIDEMIC.has(dependent_var) ? EPIDEMIC : FUNCTION_LETTERS;
  const suspect = detected_parameters.find(({ name }) => family.has(name))?.name ?? null;
  // Nos modelos conhecidos, a letra tem um significado: v é a vazão de um tanque.
  return suspect !== null && parameterMeaning(equation, suspect) === undefined ? suspect : null;
}
