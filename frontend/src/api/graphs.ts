import type { Author } from "./classrooms";
import { request, requestBlob, sendForm } from "./client";
import type { ParsedEquation } from "./math";

/** Região da página em coordenadas de 0 a 1, com origem no canto superior esquerdo. */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OcrResult {
  raw_latex: string;
  confidence: number | null;
  parsed_math: ParsedEquation | null;
  warnings: string[];
}

export interface SavedGraph {
  id: string;
  classroom_id: string;
  author: Author;
  exercise_id: string | null;
  exercise_title: string | null;
  source_attachment_id: string | null;
  source_page_number: number | null;
  crop_rect: CropRect | null;
  raw_ocr_latex: string | null;
  confirmed_latex: string;
  /** `PDE` é um estudo de calor ou de corda, que está inteiro em `params_json.field`. */
  equation_type: ParsedEquation["equation_type"] | "PDE";
  rhs_expression: string;
  params_json: Record<string, unknown>;
  view_config_json: Record<string, unknown>;
  title: string;
  /** Só o autor e o professor o veem. */
  private: boolean;
  created_at: string;
}

export interface GraphDraft {
  title: string;
  confirmed_latex: string;
  params: unknown;
  viewConfig: unknown;
  snapshot: Blob;
  exerciseId: string | null;
  anchor?: {
    attachmentId: string;
    page: number;
    rect: CropRect;
    rawLatex: string | null;
  };
}

export const readEquation = (image: Blob) =>
  sendForm<OcrResult>("/ocr/equation", { image: new File([image], "recorte.png") });

/** Os avisos da leitura, sem o último quando a equação não serviu: o campo mostra esse motivo. */
export const readingNotes = ({ warnings, parsed_math }: OcrResult): string[] =>
  parsed_math === null ? warnings.slice(0, -1) : warnings;

export const saveGraph = (classroomId: string, { anchor, ...draft }: GraphDraft) =>
  sendForm<SavedGraph>(`/classrooms/${classroomId}/graphs`, {
    title: draft.title,
    confirmed_latex: draft.confirmed_latex,
    params_json: JSON.stringify(draft.params),
    view_config_json: JSON.stringify(draft.viewConfig),
    snapshot: new File([draft.snapshot], "grafico.png", { type: "image/png" }),
    exercise_id: draft.exerciseId,
    source_attachment_id: anchor?.attachmentId,
    source_page_number: anchor && String(anchor.page),
    crop_rect: anchor && JSON.stringify(anchor.rect),
    raw_ocr_latex: anchor?.rawLatex,
  });

export const listAttachmentGraphs = (attachmentId: string) =>
  request<SavedGraph[]>(`/attachments/${attachmentId}/graphs`);
export const listClassroomGraphs = (classroomId: string) =>
  request<SavedGraph[]>(`/classrooms/${classroomId}/graphs`);
export const listMyGraphs = () => request<SavedGraph[]>("/graphs/mine");
export const fetchGraph = (id: string) => request<SavedGraph>(`/graphs/${id}`);
export const deleteGraph = (id: string) => request<void>(`/graphs/${id}`, { method: "DELETE" });
export const fetchSnapshot = (id: string) => requestBlob(`/graphs/${id}/snapshot`);
