import type { SubmissionKind } from "../api/classrooms";
import { type Report, reportFilename } from "../export/report";
import type { Study } from "./SendDialog";

export async function renderReport(report: Report, format: "pdf" | "png"): Promise<Blob> {
  return format === "pdf"
    ? (await import("../export/pdf")).reportToPdf(report)
    : (await import("../export/png")).reportToPng(report);
}

/** Conteúdo de uma publicação do Estúdio, com o arquivo gerado se o formato pede um. */
export async function composeStudy(
  report: Report,
  reopening: Pick<Study, "equation_latex" | "params_json">,
  kind: SubmissionKind,
  text: { title: string; theory: string },
): Promise<Study> {
  const study = { steps_md: report.steps, ...reopening };
  if (kind === "INTERACTIVE") return study;
  const format = kind === "PDF" ? "pdf" : "png";
  const blob = await renderReport({ ...report, ...text }, format);
  return {
    ...study,
    file: [new File([blob], reportFilename(text.title, format), { type: blob.type })],
  };
}
