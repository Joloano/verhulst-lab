import { request, sendForm, sendJson } from "./client";

export type Role = "PROFESSOR" | "STUDENT";

export interface Author {
  id: string;
  name: string;
  role: Role;
}

/** Avisos por e-mail que um aluno pode receber. */
export type NoticeKind = "round" | "deadline" | "reply" | "feedback";

export interface User extends Author {
  /** SIAPE ou matrícula; nulo em contas anteriores a este campo. */
  registration: string | null;
  email: string | null;
  must_change_password: boolean;
  /** Professor que cadastrou o aluno. */
  created_by_id: string | null;
  /** Avisos que a pessoa não quer. */
  muted_notices: NoticeKind[];
}

export interface Classroom {
  id: string;
  title: string;
  description: string;
  invite_code: string;
  professor: Author;
  /** Desde quando está arquivada, só para leitura. */
  archived_at: string | null;
}

export interface Attachment {
  id: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  page_count: number | null;
}

/** Rodada de um problema: o prazo e o sigilo das soluções. */
export interface RoundRef {
  id: string;
  title: string;
  deadline: string;
  is_open: boolean;
}

export interface Exercise {
  type: "EXERCISE";
  id: string;
  classroom_id: string;
  author: Author;
  title: string;
  statement_md: string;
  canonical_latex: string | null;
  default_params: Record<string, unknown>;
  /** A equação é só do professor: quem estuda chega a ela sozinho. */
  model_hidden: boolean;
  round: RoundRef | null;
  attachments: Attachment[];
  created_at: string;
}

export type SubmissionKind = "INTERACTIVE" | "PDF" | "IMAGE";
export type Visibility = "CLASS_FEED" | "PRIVATE";

export interface Submission {
  type: "SUBMISSION";
  id: string;
  classroom_id: string;
  exercise_id: string | null;
  author: Author;
  kind: SubmissionKind;
  title: string;
  steps_md: string;
  theory_md: string;
  equation_latex: string | null;
  params_json: Record<string, unknown>;
  visibility: Visibility;
  /** Prazo da rodada, enquanto só o autor e o professor veem o envio. */
  sealed_until: string | null;
  /** Entrega de rodada encerrada, que não muda mais. */
  locked: boolean;
  attachments: Attachment[];
  comment_count: number;
  created_at: string;
  /** Última correção feita pelo autor. */
  edited_at: string | null;
}

export type FeedItem = Exercise | Submission;
export type FeedKind = "all" | "exercises" | "files" | "interactive";

export interface FeedPage {
  items: FeedItem[];
  next_cursor: string | null;
}

export interface Comment {
  id: string;
  author: Author;
  body: string;
  created_at: string;
}

export const listClassrooms = () => request<Classroom[]>("/classrooms");
export const createClassroom = (body: { title: string; description: string }) =>
  sendJson<Classroom>("/classrooms", body);
export const joinClassroom = (invite_code: string) =>
  sendJson<Classroom>("/classrooms/join", { invite_code });
export const updateClassroom = (
  id: string,
  changes: { title?: string; description?: string; archived?: boolean },
) => sendJson<Classroom>(`/classrooms/${id}`, changes, "PATCH");
/** Apaga também o que os alunos publicaram; só os cadernos ficam. */
export const deleteClassroom = (id: string) =>
  request<void>(`/classrooms/${id}`, { method: "DELETE" });
/** O código anterior deixa de funcionar. */
export const rotateInviteCode = (id: string) =>
  request<Classroom>(`/classrooms/${id}/invite-code`, { method: "POST" });

export function fetchFeed(classroomId: string, kind: FeedKind, cursor?: string | null) {
  const query = new URLSearchParams({ kind, ...(cursor ? { cursor } : {}) });
  return request<FeedPage>(`/classrooms/${classroomId}/feed?${query}`);
}

export interface ExerciseDraft {
  title: string;
  statement_md: string;
  canonical_latex: string;
  round_id: string | null;
  default_params: Record<string, unknown>;
  /** Entrega a equação e os valores à turma. */
  shares_model: boolean;
  file: File | null;
}

export const createExercise = (classroomId: string, draft: ExerciseDraft) =>
  sendForm<Exercise>(`/classrooms/${classroomId}/exercises`, {
    ...draft,
    default_params: JSON.stringify(draft.default_params),
    shares_model: String(draft.shares_model),
  });
export const updateExercise = (id: string, { file: _, ...changes }: ExerciseDraft) =>
  sendJson<Exercise>(`/exercises/${id}`, changes, "PATCH");

export const fetchExercise = (id: string) => request<Exercise>(`/exercises/${id}`);
/** As soluções dos alunos não são apagadas. */
export const deleteExercise = (id: string) =>
  request<void>(`/exercises/${id}`, { method: "DELETE" });
/** O problema continua no mural. Se a rodada estava aberta, as soluções abrem para a turma. */
export const leaveRound = (id: string) =>
  sendJson<Exercise>(`/exercises/${id}`, { round_id: null }, "PATCH");

export const fetchAttachment = (id: string) => request<Attachment>(`/attachments/${id}`);

export interface SubmissionDraft {
  kind: SubmissionKind;
  title: string;
  visibility: Visibility;
  exercise_id?: string | null;
  steps_md?: string;
  theory_md?: string;
  equation_latex?: string;
  params_json?: string;
  /** Um PDF ou várias fotos, na ordem das páginas. */
  file?: File[];
}

/** Publica um envio novo ou, com `replaces`, troca o conteúdo de um que a pessoa já fez. */
export const publishSubmission = (
  classroomId: string,
  replaces: string | null,
  { exercise_id, ...draft }: SubmissionDraft,
) =>
  replaces === null
    ? sendForm<Submission>(`/classrooms/${classroomId}/submissions`, { ...draft, exercise_id })
    : sendForm<Submission>(`/submissions/${replaces}`, draft, "PUT");

export const fetchSubmission = (id: string) => request<Submission>(`/submissions/${id}`);
/** Leva junto o arquivo e os comentários. */
export const deleteSubmission = (id: string) =>
  request<void>(`/submissions/${id}`, { method: "DELETE" });
export const listComments = (submissionId: string) =>
  request<Comment[]>(`/submissions/${submissionId}/comments`);
export const addComment = (submissionId: string, body: string) =>
  sendJson<Comment>(`/submissions/${submissionId}/comments`, { body });
export const deleteComment = (id: string) => request<void>(`/comments/${id}`, { method: "DELETE" });
