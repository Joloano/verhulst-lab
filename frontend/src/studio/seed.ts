import type { FeedItem, RoundRef } from "../api/classrooms";
import type { SavedGraph } from "../api/graphs";
import { type FieldSnapshot, restoreField } from "../field/snapshot";
import { PRESETS } from "../lab/presets";
import { type LabSnapshot, restoreSnapshot } from "../lab/snapshot";

/** O que o Estúdio precisa para começar a partir de um conteúdo da turma. */
export interface StudioSeed {
  title: string;
  /** Enunciado do exercício, somente leitura; `null` quando a pessoa escreve o próprio. */
  statement: string | null;
  steps: string;
  exerciseId: string | null;
  /** Rodada do exercício, que define prazo e sigilo. */
  round?: RoundRef | null;
  snapshot: Partial<LabSnapshot>;
  /** Presente nos estudos de calor e de corda, que abrem em outra tela. */
  field?: FieldSnapshot | null;
}

export const BLANK_SEED: StudioSeed = {
  title: "",
  statement: null,
  steps: "",
  exerciseId: null,
  snapshot: { latex: PRESETS[0]?.latex ?? "" },
};

export function seedFromItem(item: FeedItem): StudioSeed {
  if (item.type === "EXERCISE") {
    return {
      title: item.title,
      statement: item.statement_md,
      steps: "",
      exerciseId: item.id,
      round: item.round,
      snapshot: restoreSnapshot(item.canonical_latex ?? "", item.default_params),
      field: restoreField(item.default_params),
    };
  }
  return {
    title: item.title,
    statement: null,
    steps: item.steps_md,
    exerciseId: item.exercise_id,
    snapshot: restoreSnapshot(item.equation_latex ?? "", item.params_json),
    field: restoreField(item.params_json),
  };
}

export const snapshotOfGraph = (graph: SavedGraph): LabSnapshot =>
  restoreSnapshot(graph.confirmed_latex, { ...graph.params_json, ...graph.view_config_json });

export const seedFromGraph = (graph: SavedGraph): StudioSeed => ({
  title: graph.title,
  statement: null,
  steps: "",
  exerciseId: graph.exercise_id,
  snapshot: snapshotOfGraph(graph),
});
