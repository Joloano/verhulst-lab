import type { Author, Submission } from "./classrooms";
import { request, requestBlob, sendJson } from "./client";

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
  /** Turma cujo professor pode lê-lo; nulo se ela foi excluída ou nunca houve uma. */
  classroom: { id: string; title: string } | null;
  shared: boolean;
  updated_at: string;
}

export interface Notebook extends NotebookRef {
  content: NotebookContent;
  /** Nome dos gráficos usados como figura, que podem já não existir na biblioteca. */
  figure_titles: Record<string, string>;
  /** Devolutiva do professor. */
  feedback: string;
}

/** Os da própria pessoa, inclusive de turmas de que ela saiu. */
export const listMyNotebooks = () => request<NotebookRef[]>("/notebooks");
/** Os que a turma compartilhou com o professor. */
export const listSharedNotebooks = (classroomId: string) =>
  request<NotebookRef[]>(`/classrooms/${classroomId}/notebooks`);
export const createNotebook = (title: string, classroomId: string | null) =>
  sendJson<Notebook>("/notebooks", { title, classroom_id: classroomId });
export const fetchNotebook = (id: string) => request<Notebook>(`/notebooks/${id}`);
export const saveNotebook = ({ id, title, content, shared, updated_at }: Notebook) =>
  sendJson<Notebook>(`/notebooks/${id}`, { title, content, shared, base: updated_at }, "PUT");
export const sendFeedback = (id: string, feedback: string) =>
  sendJson<Notebook>(`/notebooks/${id}/feedback`, { feedback }, "PUT");
export const deleteNotebook = (id: string) =>
  request<void>(`/notebooks/${id}`, { method: "DELETE" });
/** Imagem de uma figura, guardada pelo caderno mesmo que o gráfico seja excluído. */
export const fetchFigure = (id: string, graphId: string) =>
  requestBlob(`/notebooks/${id}/figures/${graphId}`);
export const listMySubmissions = () => request<Submission[]>("/submissions/mine");
