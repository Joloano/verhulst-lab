import type { Exercise, Submission } from "../api/classrooms";
import type { SavedGraph } from "../api/graphs";
import { type FieldSnapshot, restoreField } from "../field/snapshot";
import { PRESETS } from "../lab/presets";
import { type LabSnapshot, restoreSnapshot } from "../lab/snapshot";

/** Ponto de partida de um trabalho no Estúdio. */
export interface StudioSeed {
  title: string;
  steps: string;
  /** Exercício que se resolve. Dá o enunciado, somente leitura, e a rodada, com prazo e sigilo. */
  exercise: Exercise | null;
  snapshot: Partial<LabSnapshot>;
  /** Solução publicada de que o trabalho partiu, de quem quer que seja. */
  submission?: Submission;
  /** Presente nos estudos de calor e de corda, que abrem em outra tela. */
  field?: FieldSnapshot | null;
  /** Distingue o rascunho deste trabalho dos demais. */
  draft: string;
}

export const BLANK_SEED: StudioSeed = {
  title: "",
  steps: "",
  exercise: null,
  snapshot: { latex: PRESETS[0]?.latex ?? "" },
  draft: "livre",
};

export const seedFromExercise = (exercise: Exercise): StudioSeed => ({
  title: exercise.title,
  steps: "",
  exercise,
  snapshot: restoreSnapshot(exercise.canonical_latex ?? "", exercise.default_params),
  field: restoreField(exercise.default_params),
  draft: exercise.id,
});

export const seedFromSubmission = (item: Submission, exercise: Exercise | null): StudioSeed => ({
  title: item.title,
  steps: item.steps_md,
  exercise,
  submission: item,
  snapshot: restoreSnapshot(item.equation_latex ?? "", item.params_json),
  field: restoreField(item.params_json),
  draft: `solucao-${item.id}`,
});

export const snapshotOfGraph = (graph: SavedGraph): LabSnapshot =>
  restoreSnapshot(graph.confirmed_latex, { ...graph.params_json, ...graph.view_config_json });

export const seedFromGraph = (graph: SavedGraph, exercise: Exercise | null): StudioSeed => ({
  title: graph.title,
  steps: "",
  exercise,
  snapshot: snapshotOfGraph(graph),
  field: restoreField(graph.params_json),
  draft: `grafico-${graph.id}`,
});
