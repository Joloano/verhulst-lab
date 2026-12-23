/** Texto em Markdown, com fórmulas entre `$`. */
type Text = string;

interface BaseStep {
  id: string;
  /** Nome curto, usado no painel do professor. */
  title: string;
  prompt: Text;
  /** Reveladas uma a uma; a última ainda não entrega a resposta. */
  hints?: Text[];
  /** Aparece depois de resolver ou de pedir a explicação. */
  explain: Text;
  /** O que passa a constar no quadro da aula. */
  board?: Text;
}

export interface ChoiceStep extends BaseStep {
  kind: "choice";
  options: { text: Text; correct?: true; feedback: Text }[];
}

export interface NumberStep extends BaseStep {
  kind: "number";
  answer: number;
  /** Diferença absoluta aceita. */
  tolerance: number;
  unit: string;
  /** Erros previsíveis e o que dizer sobre cada um. */
  mistakes?: { value: number; feedback: Text }[];
}

export interface EquationStep extends BaseStep {
  kind: "equation";
  type: "ODE_1ST" | "EXPLICIT_FN";
  expected: string;
  /** Valores para comparar a equação do aluno com a esperada. */
  values: Record<string, number>;
  /** LaTeX inicial, em geral só o lado esquerdo. */
  start: string;
  mistakes?: { expression: string; feedback: Text }[];
}

export interface SketchStep extends BaseStep {
  kind: "sketch";
}

export interface CompareStep extends BaseStep {
  kind: "compare";
  /** Aula e etapa em que a previsão foi desenhada. */
  source: { lesson: number; step: string };
}

export interface OpenStep extends BaseStep {
  kind: "open";
  placeholder: string;
}

export interface ExperimentStep extends BaseStep {
  kind: "experiment";
  experiment: "fit" | "harvest" | "euler";
  /** O que precisa ser alcançado nos controles. */
  goal: string;
}

export type Step =
  | ChoiceStep
  | NumberStep
  | EquationStep
  | SketchStep
  | CompareStep
  | OpenStep
  | ExperimentStep;

export interface Lesson {
  number: number;
  title: string;
  /** A situação que dá sentido à aula. */
  problem: Text;
  steps: Step[];
  /** Formalização, só depois do trabalho do aluno. */
  synthesis: Text;
  teacher: {
    goal: string;
    minutes: number;
    questions: string[];
    watch: string;
  };
}
