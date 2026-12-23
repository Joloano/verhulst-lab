import type { Author } from "./classrooms";
import { request, sendJson } from "./client";

export interface Message {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export interface Conversation {
  student: Author;
  unread: number;
  last_at: string | null;
  /** A última mensagem é do aluno. */
  awaiting_reply: boolean;
}

const path = (classroomId: string, studentId = "") =>
  `/classrooms/${classroomId}/conversations${studentId && `/${studentId}`}`;

/** O professor recebe uma por aluno; o aluno, só a dele. */
export const listConversations = (classroomId: string) =>
  request<Conversation[]>(path(classroomId));
export const listMessages = (classroomId: string, studentId: string) =>
  request<Message[]>(path(classroomId, studentId));
export const sendMessage = (classroomId: string, studentId: string, body: string) =>
  sendJson<Message>(path(classroomId, studentId), { body });
export const markRead = (classroomId: string, studentId: string) =>
  request<void>(`${path(classroomId, studentId)}/read`, { method: "POST" });
