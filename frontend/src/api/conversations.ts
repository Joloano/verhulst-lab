import type { Author } from "./classrooms";
import { request, sendJson } from "./client";

export interface Message {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
  read_at: string | null;
}

export interface MessageChanges {
  items: Message[];
  /** Vai em `since` na próxima consulta, que então traz só o que mudou. */
  as_of: string;
}

export interface MessagePage extends MessageChanges {
  has_earlier: boolean;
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
/** As mensagens mais recentes ou, com `before`, as que vieram logo antes daquela. */
export const fetchMessages = (classroomId: string, studentId: string, before?: string) =>
  request<MessagePage>(`${path(classroomId, studentId)}${before ? `?before=${before}` : ""}`);
export const fetchChanges = (classroomId: string, studentId: string, since: string) =>
  request<MessageChanges>(
    `${path(classroomId, studentId)}/changes?since=${encodeURIComponent(since)}`,
  );
export const sendMessage = (classroomId: string, studentId: string, body: string) =>
  sendJson<Message>(path(classroomId, studentId), { body });
export const markRead = (classroomId: string, studentId: string) =>
  request<void>(`${path(classroomId, studentId)}/read`, { method: "POST" });
