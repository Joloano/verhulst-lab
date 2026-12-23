import type { ParsedEquation } from "../api/math";
import { PRESETS } from "./presets";

const PARAMETERS: Record<string, string> = {
  r: "taxa de crescimento",
  K: "capacidade",
  h: "colheita",
  a: "força da sazonalidade",
  w: "frequência",
};

/** Significado dos parâmetros, só nos modelos conhecidos: em outra equação, `a` seria outra coisa. */
export function parameterMeaning(equation: ParsedEquation, name: string): string | undefined {
  const known = PRESETS.some((preset) => preset.rhs === equation.rhs_expression);
  return known ? PARAMETERS[name] : undefined;
}
