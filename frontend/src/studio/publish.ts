import type { SubmissionKind } from "../api/classrooms";
import { type Report, reportFilename } from "../export/report";
import { type LabSnapshot, paramsOf } from "../lab/snapshot";
import type { Format, Study } from "./SendDialog";

export const FORMATS: readonly Format[] = [
  { id: "INTERACTIVE", label: "Interativa", hint: "A turma abre no Estúdio e move os sliders." },
  { id: "PDF", label: "PDF", hint: "Enunciado, passos, parâmetros e gráfico." },
  { id: "IMAGE", label: "Foto (PNG)", hint: "Cartão com equação, parâmetros e gráfico." },
];

export async function renderReport(report: Report, format: "pdf" | "png"): Promise<Blob> {
  return format === "pdf"
    ? (await import("../export/pdf")).reportToPdf(report)
    : (await import("../export/png")).reportToPng(report);
}

/** Conteúdo de uma publicação do Estúdio, com o arquivo gerado se o formato pede um. */
export async function composeStudy(
  report: Report,
  snapshot: LabSnapshot,
  kind: SubmissionKind,
  text: { title: string; theory: string },
): Promise<Study> {
  const study = {
    steps_md: report.steps,
    equation_latex: snapshot.latex,
    params_json: JSON.stringify(paramsOf(snapshot)),
  };
  if (kind === "INTERACTIVE") return study;
  const format = kind === "PDF" ? "pdf" : "png";
  const blob = await renderReport({ ...report, ...text }, format);
  return {
    ...study,
    file: [new File([blob], reportFilename(text.title, format), { type: blob.type })],
  };
}
