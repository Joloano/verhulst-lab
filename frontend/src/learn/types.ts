import type { PathId } from "../api/lessons";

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
  type: "ODE_1ST" | "ODE_2ND" | "EXPLICIT_FN";
  /** A função procurada, como `P`. Ela depende sempre do tempo, `t`. */
  unknown: string;
  expected: string;
  /** Letras que podem aparecer, com valores para comparar a equação do aluno com a esperada. */
  values: Record<string, number>;
  /**
   * Onde comparar, em pontos com significado na história: valores da função ou, se ela é
   * explícita, instantes. O primeiro em que as duas diferem é mostrado à pessoa.
   */
  probes: readonly number[];
  /** LaTeX inicial, em geral só o lado esquerdo. */
  start: string;
  mistakes?: { expression: string; feedback: Text }[];
}

export interface SketchStep extends BaseStep {
  kind: "sketch";
  /** Aula em que a previsão volta, ao lado do modelo. */
  comparedIn: number;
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
  experiment: "fit" | "harvest" | "euler" | "dice" | "damper";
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

/** Onde a previsão é desenhada e com o que ela é comparada depois. */
export interface PredictionSpace {
  tMax: number;
  yMin: number;
  yMax: number;
  xLabel: string;
  yLabel: string;
  /** Alternativa ao desenho, para quem usa teclado ou leitor de tela. */
  shapes: readonly { id: string; label: string; f: (t: number) => number }[];
  model: { label: string; f: (t: number) => number };
}

/** Aulas em sequência, em torno do mesmo problema. */
export interface LessonPath {
  id: PathId;
  /** Nome curto, para a aba. */
  name: string;
  title: string;
  /** O que o aluno lê antes de começar. */
  invitation: string;
  /** Do que trata, para o professor decidir quando abrir. */
  overview: string;
  prediction: PredictionSpace;
  lessons: readonly Lesson[];
}
