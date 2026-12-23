import { sendJson } from "./client";

export interface ParameterSpec {
  name: string;
  default: number;
  min: number;
  max: number;
  step: number;
}

export interface ParsedEquation {
  equation_type: "ODE_1ST" | "EXPLICIT_FN";
  dependent_var: string;
  independent_var: string;
  rhs_expression: string;
  analytic_closed_form: string | null;
  detected_parameters: ParameterSpec[];
}

export const parseEquation = (latex: string, signal?: AbortSignal) =>
  sendJson<ParsedEquation>("/math/parse", { latex }, "POST", signal);
