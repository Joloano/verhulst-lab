import { Eraser, Undo2 } from "lucide-react";
import { useState } from "react";

import { errorMessage } from "../api/client";
import { readEquation } from "../api/graphs";
import { MathField } from "../math/MathField";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { type Stroke, inkToPng } from "./ink";
import { InkPad } from "./InkPad";

interface Props {
  /** Um passo pode ser uma integral, que não vira gráfico; a equação do modelo precisa virar. */
  purpose: "equation" | "step";
  onUse: (latex: string) => void;
  onClose: () => void;
}

export function HandwritingDialog({ purpose, onUse, onClose }: Props) {
  const [strokes, setStrokes] = useState<readonly Stroke[]>([]);
  const [reading, setReading] = useState(false);
  const [latex, setLatex] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);

  async function read() {
    setReading(true);
    setNotes([]);
    try {
      const result = await readEquation(await inkToPng(strokes));
      setLatex(result.raw_latex);
      // Sem gráfico possível, o último aviso é o motivo, que não importa em um passo.
      const irrelevant = purpose === "step" && result.parsed_math === null;
      setNotes(irrelevant ? result.warnings.slice(0, -1) : result.warnings);
    } catch (error) {
      // Sem leitura, o campo abre assim mesmo: a pessoa pode digitar.
      setLatex((current) => current ?? "");
      setNotes([errorMessage(error)]);
    } finally {
      setReading(false);
    }
  }

  const empty = strokes.length === 0;
  return (
    <Dialog title="Escrever à mão" size="wide" onClose={onClose}>
      <InkPad strokes={strokes} onStroke={(stroke) => setStrokes([...strokes, stroke])} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={empty} onClick={() => setStrokes(strokes.slice(0, -1))}>
          <Undo2 size={16} aria-hidden="true" />
          Desfazer traço
        </Button>
        <Button disabled={empty} onClick={() => setStrokes([])}>
          <Eraser size={16} aria-hidden="true" />
          Limpar
        </Button>
        <Button
          variant={latex === null ? "primary" : "secondary"}
          disabled={empty || reading}
          onClick={() => void read()}
          className="ml-auto"
        >
          {reading ? "Lendo…" : latex === null ? "Ler o que escrevi" : "Ler de novo"}
        </Button>
      </div>
      <div aria-live="polite" className="mt-3 space-y-1 text-sm">
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
      {latex !== null && (
        <div className="mt-3 border-t border-border pt-3">
          <p className="mb-1 text-sm font-medium">Confira a leitura e corrija se precisar</p>
          <MathField label="Conta lida" value={latex} onChange={setLatex} palette />
          <Button
            variant="primary"
            className="mt-3"
            disabled={!latex.trim() || reading}
            onClick={() => onUse(latex)}
          >
            Usar esta conta
          </Button>
        </div>
      )}
    </Dialog>
  );
}
