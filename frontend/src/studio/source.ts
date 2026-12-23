import { type Exercise, fetchExercise, fetchSubmission } from "../api/classrooms";
import { fetchGraph } from "../api/graphs";
import { HEAT, WAVE } from "../field/snapshot";
import {
  BLANK_SEED,
  seedFromExercise,
  seedFromGraph,
  seedFromSubmission,
  type StudioSeed,
} from "./seed";

/** De onde parte o trabalho aberto no Estúdio. Vai no endereço da página, depois de `#estudio`. */
export type StudioSource = LocalSource | RemoteSource;
/** Estudo que não depende da turma. */
export interface LocalSource {
  kind: "livre" | "calor" | "corda";
}
export interface RemoteSource {
  kind: "exercicio" | "solucao" | "grafico";
  id: string;
}

export function studioPath(source: StudioSource): string {
  if ("id" in source) return `${source.kind}/${source.id}`;
  return source.kind === "livre" ? "" : source.kind;
}

/** O endereço vem de fora: só um identificador simples chega aos pedidos ao servidor. */
const REMOTE = /^(exercicio|solucao|grafico)\/([\w-]+)$/;

export function parseStudioPath(path: string): StudioSource {
  if (path === "calor" || path === "corda") return { kind: path };
  const [, kind, id] = REMOTE.exec(path) ?? [];
  return kind && id ? { kind: kind as RemoteSource["kind"], id } : { kind: "livre" };
}

const LOCAL_SEEDS: Record<LocalSource["kind"], StudioSeed> = {
  livre: BLANK_SEED,
  calor: { ...BLANK_SEED, draft: "calor", field: HEAT },
  corda: { ...BLANK_SEED, draft: "corda", field: WAVE },
};
export const localSeed = (kind: LocalSource["kind"]): StudioSeed => LOCAL_SEEDS[kind];

export interface LoadedWork {
  classroomId: string;
  seed: StudioSeed;
}

/**
 * Busca o trabalho pelo endereço. Uma solução ou um gráfico ligado a um exercício traz junto o
 * enunciado e a rodada: sem eles, publicar de novo quebraria o sigilo.
 */
export async function loadWork({ kind, id }: RemoteSource): Promise<LoadedWork> {
  const linked = async (exerciseId: string | null): Promise<Exercise | null> =>
    exerciseId === null ? null : fetchExercise(exerciseId);
  if (kind === "exercicio") {
    const exercise = await fetchExercise(id);
    return { classroomId: exercise.classroom_id, seed: seedFromExercise(exercise) };
  }
  if (kind === "solucao") {
    const submission = await fetchSubmission(id);
    const exercise = await linked(submission.exercise_id);
    return { classroomId: submission.classroom_id, seed: seedFromSubmission(submission, exercise) };
  }
  const graph = await fetchGraph(id);
  const exercise = await linked(graph.exercise_id);
  return { classroomId: graph.classroom_id, seed: seedFromGraph(graph, exercise) };
}
