import { sendJson } from "./client";

export interface ParameterSpec {
  name: string;
  default: number;
  min: number;
  max: number;
  step: number;
}

export interface ParsedEquation {
  equation_type: "ODE_1ST" | "ODE_2ND" | "EXPLICIT_FN";
  dependent_var: string;
  independent_var: string;
  rhs_expression: string;
  analytic_closed_form: string | null;
  detected_parameters: ParameterSpec[];
  /** A equação com a derivada isolada; nulo se ela já foi escrita assim. */
  isolated_latex: string | null;
}

/** Como o servidor chama a primeira derivada nas equações de segunda ordem. */
export const rateName = (equation: ParsedEquation) => `${equation.dependent_var}_dot`;

export const parseEquation = (latex: string, signal?: AbortSignal) =>
  sendJson<ParsedEquation>("/math/parse", { latex }, "POST", signal);
