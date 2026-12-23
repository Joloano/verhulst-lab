import type { Author, Exercise, RoundRef, SubmissionKind } from "./classrooms";
import { request, sendJson } from "./client";

export interface Delivery {
  submission_id: string;
  exercise_id: string;
  author: Author;
  title: string;
  kind: SubmissionKind;
  created_at: string;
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
export const updateRound = (id: string, draft: RoundDraft) =>
  sendJson<RoundRef>(`/rounds/${id}`, draft, "PUT");
export const deleteRound = (id: string) => request<void>(`/rounds/${id}`, { method: "DELETE" });
