import { diagnosticRows, type DiagnosticRow } from "../lab/Diagnostics";
import type { Figure } from "../lab/figure";
import type { Laboratory } from "../lab/useLaboratory";
import { formatNumber } from "../format";

export interface Report {
  title: string;
  statement: string;
  steps: string;
  /** Teoria utilizada, informada ao publicar. */
  theory?: string;
  latex: string;
  parameters: DiagnosticRow[];
  diagnostics: DiagnosticRow[];
  figure: Figure;
}

/** `null` enquanto não há um gráfico correspondente à equação digitada. */
export function buildReport(
  lab: Laboratory,
  text: Pick<Report, "title" | "statement" | "steps">,
  { hidesDiagnostics = false } = {},
): Report | null {
  const { status, equation, result, figure, snapshot } = lab;
  if (status !== "ready" || !equation || !result?.ok || !figure) return null;
  const parameters = Object.entries(snapshot.values);
  if (equation.equation_type !== "EXPLICIT_FN") {
    parameters.push([`${equation.dependent_var}0`, snapshot.y0]);
    if (equation.equation_type === "ODE_2ND") parameters.push(["v0", snapshot.v0]);
    if (equation.second) parameters.push([`${equation.second.dependent_var}0`, snapshot.v0]);
    parameters.push(["dt", snapshot.dt]);
  }
  parameters.push(["t_max", snapshot.tMax]);
  return {
    ...text,
    title: text.title.trim() || "Resolução",
    latex: snapshot.latex,
    parameters: parameters.map(([label, value]) => ({ label, value: formatNumber(value) })),
    diagnostics: hidesDiagnostics ? [] : diagnosticRows(equation, result.data),
    figure,
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function reportFilename(title: string, extension: "pdf" | "png" | "tex"): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${slug || "resolucao"}.${extension}`;
}

export function dataUrlToBlob(url: string): Blob {
  const [header = "", data = ""] = url.split(",");
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: /^data:([^;]+)/.exec(header)?.[1] ?? "" });
}
