import type { Author, Exercise, RoundRef, SubmissionKind } from "./classrooms";
import { request, sendJson } from "./client";

export interface Delivery {
  submission_id: string;
  exercise_id: string;
  author: Author;
  title: string;
  kind: SubmissionKind;
  /** Feita no Estúdio, onde também se corrige. */
  from_studio: boolean;
  /** Da última correção, se houve. */
  delivered_at: string;
  late: boolean;
}

export interface Round extends RoundRef {
  /** Parte da teoria que os problemas exercitam. */
  focus: string;
  meeting_at: string | null;
  meeting_place: string;
  exercises: Exercise[];
  /** Com a rodada aberta, o aluno só recebe as próprias. */
  deliveries: Delivery[];
}

export interface Rounds {
  rounds: Round[];
  /** Vazio para os alunos. */
  students: Author[];
}

export interface RoundDraft {
  title: string;
  focus: string;
  deadline: string;
  meeting_at: string | null;
  meeting_place: string;
}

export const listRounds = (classroomId: string) =>
  request<Rounds>(`/classrooms/${classroomId}/rounds`);
export const createRound = (classroomId: string, draft: RoundDraft) =>
  sendJson<RoundRef>(`/classrooms/${classroomId}/rounds`, draft);
/**
 * Em uma rodada aberta, o servidor recusa (409) um prazo que já passou. `closes` a encerra e abre
 * as soluções, pelo relógio do servidor.
 */
export const updateRound = (id: string, draft: RoundDraft, closes = false) => {
  const { title, focus, deadline, meeting_at, meeting_place } = draft;
  const body = { title, focus, deadline, meeting_at, meeting_place, closes };
  return sendJson<RoundRef>(`/rounds/${id}`, body, "PUT");
};
export const deleteRound = (id: string) => request<void>(`/rounds/${id}`, { method: "DELETE" });
