import { sendJson } from "./client";

export interface ParameterSpec {
  name: string;
  default: number;
  min: number;
  max: number;
  step: number;
}

export interface ParsedEquation {
  equation_type: "ODE_1ST" | "ODE_2ND" | "EXPLICIT_FN" | "SYSTEM";
  dependent_var: string;
  independent_var: string;
  rhs_expression: string;
  analytic_closed_form: string | null;
  detected_parameters: ParameterSpec[];
  /** A equação com a derivada isolada; nulo se ela já foi escrita assim. */
  isolated_latex: string | null;
  /** A outra equação, em um sistema. */
  second?: { dependent_var: string; rhs_expression: string } | null;
}

/** Como o servidor chama a primeira derivada nas equações de segunda ordem. */
export const rateName = (equation: ParsedEquation) => `${equation.dependent_var}_dot`;

/** O lado direito, ou os dois, se for um sistema. */
export const expressionsOf = ({ rhs_expression, second }: ParsedEquation) =>
  second ? `${rhs_expression}; ${second.rhs_expression}` : rhs_expression;

/** Parcela de um lado de uma conta. */
export interface StepTerm {
  /** `differential` é um dt fora de uma integral; `derivative`, o operador d/dt. */
  kind: "value" | "integral" | "differential" | "derivative";
  /** O próprio valor, o que se integra ou o que se deriva. */
  expression: string;
  /** Em relação a quê; nulo em um valor. */
  variable: string | null;
}

export interface Relation {
  left: StepTerm[];
  right: StepTerm[];
}

/** Uma equação ou solução, ou uma relação entre dois lados. */
export interface ParsedEquality {
  equation: ParsedEquation | null;
  relation: Relation | null;
}

/** Do que trata a equação que a pessoa resolve. */
export type StepModel = Pick<
  ParsedEquation,
  "equation_type" | "dependent_var" | "independent_var" | "second" | "detected_parameters"
>;

/** Se d é uma constante do modelo: em y' = -cy + dxy, dx é d vezes x. */
export const hasD = ({ detected_parameters }: StepModel) =>
  detected_parameters.some(({ name }) => name === "d");

/** Lê um passo da resolução de `model`. Uma cadeia, como `a = b = c`, são duas igualdades. */
export const parseStep = (latex: string, model: StepModel) =>
  sendJson<ParsedEquality[]>("/math/step", {
    latex,
    dependent: model.dependent_var,
    independent: model.independent_var,
    order: model.equation_type === "ODE_2ND" ? 2 : 1,
    second: model.second?.dependent_var ?? null,
    has_d: hasD(model),
  });

export const parseEquation = (latex: string, signal?: AbortSignal) =>
  sendJson<ParsedEquation>("/math/parse", { latex }, "POST", signal);
