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

/** Quem assina ou orienta o trabalho. */
export interface Person {
  name: string;
  institution: string;
  email: string;
}

export interface NotebookContent {
  /** Em ordem. Vazio, o trabalho sai com o nome da conta. */
  authors: Person[];
  advisors: Person[];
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
  /** Nulo enquanto o professor não escreveu. */
  feedback_at: string | null;
  /** O autor ainda não abriu a devolutiva. */
  feedback_unread: boolean;
  /** O autor gravou depois da devolutiva. */
  changed_since_feedback: boolean;
}

export interface Notebook extends NotebookRef {
  content: NotebookContent;
  /** Nome dos gráficos usados como figura, que podem já não existir na biblioteca. */
  figure_titles: Record<string, string>;
  /** Devolutiva do professor. */
  feedback: string;
}

/** Uma conexão parada conta como queda: sem isto, uma gravação sem fim seguraria as seguintes. */
const TIMEOUT_MS = 20_000;

/** Os da própria pessoa, inclusive de turmas de que ela saiu. */
export const listMyNotebooks = () => request<NotebookRef[]>("/notebooks");
/** Os que a turma compartilhou com o professor. */
export const listSharedNotebooks = (classroomId: string) =>
  request<NotebookRef[]>(`/classrooms/${classroomId}/notebooks`);
export const createNotebook = (title: string, classroomId: string | null) => {
  const body = { title, classroom_id: classroomId };
  return sendJson<Notebook>("/notebooks", body, "POST", AbortSignal.timeout(TIMEOUT_MS));
};
export const fetchNotebook = (id: string) =>
  request<Notebook>(`/notebooks/${id}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
/** `base` é a versão de que o texto partiu: se outra foi gravada depois, o servidor recusa. */
export const saveNotebook = (
  id: string,
  { title, content, shared }: Pick<Notebook, "title" | "content" | "shared">,
  base: string,
) => {
  const body = { title, content, shared, base };
  return sendJson<Notebook>(`/notebooks/${id}`, body, "PUT", AbortSignal.timeout(TIMEOUT_MS));
};
export const sendFeedback = (id: string, feedback: string) =>
  sendJson<Notebook>(`/notebooks/${id}/feedback`, { feedback }, "PUT");
export const markFeedbackRead = (id: string) =>
  request<void>(`/notebooks/${id}/feedback/read`, { method: "POST" });
export const deleteNotebook = (id: string) =>
  request<void>(`/notebooks/${id}`, { method: "DELETE" });
/** Imagem de uma figura, guardada pelo caderno mesmo que o gráfico seja excluído. */
export const fetchFigure = (id: string, graphId: string) =>
  requestBlob(`/notebooks/${id}/figures/${graphId}`);
export const listMySubmissions = () => request<Submission[]>("/submissions/mine");
