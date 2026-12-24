import { request, sendJson } from "./client";

/** Percursos que o servidor aceita: `LessonPath`, em `db/models.py`. */
export type PathId = "logistica" | "decaimento" | "massa-mola";

/** Uma etapa de uma aula de um percurso. */
export interface StepPlace {
  path: PathId;
  lesson: number;
  step: string;
}

export interface StepResponse extends StepPlace {
  answer: unknown;
  solved: boolean;
  finished: boolean;
  first_try: boolean;
  attempts: number;
  hints_used: number;
  feedback: string | null;
}

export interface StudentResponse extends StepResponse {
  user_id: string;
  wrong_answers: string[];
}

export interface Overview {
  students: { id: string; name: string }[];
  responses: StudentResponse[];
}

export interface AnswerDraft {
  answer: unknown;
  /** `null` em previsões e respostas abertas. */
  correct: boolean | null;
  finished: boolean;
  hints_used: number;
  label?: string;
}

/** Quantas aulas de cada percurso estão abertas; o que não aparece está fechado. */
export type Released = Partial<Record<PathId, number>>;

const url = (classroomId: string, suffix = "") => `/classrooms/${classroomId}/lessons${suffix}`;
const stepUrl = (classroomId: string, { path, lesson, step }: StepPlace) =>
  url(classroomId, `/${path}/${lesson}/${step}`);

export const fetchLessons = (classroomId: string) =>
  request<{ released: Released; responses: StepResponse[] }>(url(classroomId));
export const releaseLessons = (classroomId: string, path: PathId, released: number) =>
  sendJson<{ released: number }>(url(classroomId, "/release"), { path, released }, "PUT");
export const fetchOverview = (classroomId: string, path: PathId) =>
  request<Overview>(url(classroomId, `/${path}/overview`));
export const sendAnswer = (classroomId: string, place: StepPlace, body: AnswerDraft) =>
  sendJson<StepResponse>(stepUrl(classroomId, place), body, "PUT");
export const sendFeedback = (classroomId: string, response: StudentResponse, body: string) =>
  sendJson<StepResponse>(
    `${stepUrl(classroomId, response)}/feedback/${response.user_id}`,
    { body },
    "PUT",
  );
