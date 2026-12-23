import type { ParsedEquation } from "../api/math";
import { PRESETS } from "./presets";

/** Significado dos parâmetros, só nos modelos conhecidos: em outra equação, `a` seria outra coisa. */
export const parameterMeaning = (equation: ParsedEquation, name: string): string | undefined =>
  PRESETS.find((preset) => preset.rhs === equation.rhs_expression)?.meanings[name];
