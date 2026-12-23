import { request, sendJson } from "./client";

export interface StepResponse {
  lesson: number;
  step: string;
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
  released: number;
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

const path = (classroomId: string, suffix = "") => `/classrooms/${classroomId}/lessons${suffix}`;

export const fetchLessons = (classroomId: string) =>
  request<{ released: number; responses: StepResponse[] }>(path(classroomId));
export const releaseLessons = (classroomId: string, released: number) =>
  sendJson<{ released: number }>(path(classroomId, "/release"), { released }, "PUT");
export const fetchOverview = (classroomId: string) =>
  request<Overview>(path(classroomId, "/overview"));
export const sendAnswer = (classroomId: string, lesson: number, step: string, body: AnswerDraft) =>
  sendJson<StepResponse>(path(classroomId, `/${lesson}/${step}`), body, "PUT");
export const sendFeedback = (
  classroomId: string,
  { lesson, step, user_id }: StudentResponse,
  body: string,
) =>
  sendJson<StepResponse>(
    path(classroomId, `/${lesson}/${step}/feedback/${user_id}`),
    { body },
    "PUT",
  );
