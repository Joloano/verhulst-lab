import { ChartLine, FileDown, ImageDown, Send } from "lucide-react";
import { useState } from "react";

import { downloadBlob, type Report, reportFilename } from "../export/report";
import { Button } from "../ui/Button";
import { renderReport } from "./publish";

interface Props {
  /** `null` enquanto não há um gráfico. */
  report: Report | null;
  /** Sem turma, ou em uma turma arquivada, dá para baixar, mas não para guardar nem publicar. */
  canShare: boolean;
  sendLabel: string;
  onSave: () => void;
  onSend: () => void;
}

/** Baixar, salvar e publicar: o mesmo nas duas telas do Estúdio. */
export function ReportActions({ report, canShare, sendLabel, onSave, onSend }: Props) {
  const [exporting, setExporting] = useState<"pdf" | "png" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function exportAs(format: "pdf" | "png") {
    if (!report) return;
    setExporting(format);
    setError(null);
    try {
      const blob = await renderReport(report, format);
      downloadBlob(blob, reportFilename(report.title, format));
    } catch (failure) {
      console.error(failure);
      setError(`Não foi possível gerar o ${format.toUpperCase()}. Tente de novo.`);
    } finally {
      setExporting(null);
    }
  }

  return (
    <>
      {error && (
        <span role="alert" className="text-sm text-danger">
          {error}
        </span>
      )}
      <Button disabled={!report || exporting !== null} onClick={() => void exportAs("png")}>
        <ImageDown size={16} aria-hidden="true" />
        {exporting === "png" ? "Gerando PNG…" : "Baixar PNG"}
      </Button>
      <Button disabled={!report || exporting !== null} onClick={() => void exportAs("pdf")}>
        <FileDown size={16} aria-hidden="true" />
        {exporting === "pdf" ? "Gerando PDF…" : "Baixar PDF"}
      </Button>
      {canShare && (
        <>
          <Button disabled={!report} onClick={onSave}>
            <ChartLine size={16} aria-hidden="true" />
            Salvar gráfico
          </Button>
          <Button variant="primary" disabled={!report} onClick={onSend}>
            <Send size={16} aria-hidden="true" />
            {sendLabel}
          </Button>
        </>
      )}
    </>
  );
}
