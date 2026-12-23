import type { Author, Submission } from "./classrooms";
import { request, sendJson } from "./client";

export type SectionId =
  | "abstract"
  | "keywords"
  | "introduction"
  | "theory"
  | "methods"
  | "development"
  | "results"
  | "conclusion";

export interface NotebookFigure {
  graph_id: string;
  caption: string;
}

export interface NotebookContent {
  sections: Partial<Record<SectionId, string>>;
  /** Referências completas, com o título em destaque entre `**`. */
  references: string[];
  figures: NotebookFigure[];
}

export interface NotebookRef {
  id: string;
  title: string;
  author: Author;
  shared: boolean;
  updated_at: string;
}

export interface Notebook extends NotebookRef {
  content: NotebookContent;
  /** Devolutiva do professor. */
  feedback: string;
}

export const listNotebooks = (classroomId: string) =>
  request<NotebookRef[]>(`/classrooms/${classroomId}/notebooks`);
export const createNotebook = (classroomId: string, title: string) =>
  sendJson<Notebook>(`/classrooms/${classroomId}/notebooks`, { title });
export const fetchNotebook = (id: string) => request<Notebook>(`/notebooks/${id}`);
export const saveNotebook = ({ id, title, content, shared, updated_at }: Notebook) =>
  sendJson<Notebook>(`/notebooks/${id}`, { title, content, shared, base: updated_at }, "PUT");
export const sendFeedback = (id: string, feedback: string) =>
  sendJson<Notebook>(`/notebooks/${id}/feedback`, { feedback }, "PUT");
export const deleteNotebook = (id: string) =>
  request<void>(`/notebooks/${id}`, { method: "DELETE" });
export const listMySubmissions = (classroomId: string) =>
  request<Submission[]>(`/classrooms/${classroomId}/submissions/mine`);
