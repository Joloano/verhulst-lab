import { FlaskConical, RotateCcw, Trash2, X } from "lucide-react";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";

import { errorMessage, isTemporary } from "../api/client";
import {
  type CropRect,
  deleteGraph,
  type OcrResult,
  readEquation,
  readingNotes,
  type SavedGraph,
  saveGraph,
} from "../api/graphs";
import { dataUrlToBlob } from "../export/report";
import { Controls } from "../lab/Controls";
import { EquationEditor } from "../lab/EquationEditor";
import { GraphPanel } from "../lab/GraphPanel";
import { figureToPng } from "../lab/Plot";
import { graphConfigOf } from "../lab/snapshot";
import { type Laboratory, useLaboratory } from "../lab/useLaboratory";
import { snapshotOfGraph } from "../studio/seed";
import { Button } from "../ui/Button";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";
import { Loading } from "../ui/LoadState";

export interface Crop {
  id: number;
  page: number;
  rect: CropRect;
  image: Blob;
}

function Panel(props: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <aside
      aria-label={props.title}
      className="flex max-h-[60%] w-full shrink-0 flex-col border-t border-border bg-surface lg:max-h-none lg:w-[30rem] lg:border-t-0 lg:border-l"
    >
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-4">
        <h2 className="truncate text-sm font-semibold">{props.title}</h2>
        <button type="button" aria-label="Fechar painel" onClick={props.onClose} className="p-1">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{props.children}</div>
    </aside>
  );
}

const LabBody = ({ lab }: { lab: Laboratory }) => (
  <>
    <div className="px-4 pt-3">
      <EquationEditor lab={lab} />
      <Controls lab={lab} />
    </div>
    <div className="mt-3 border-t border-border">
      <GraphPanel lab={lab} />
    </div>
  </>
);

/** Miniatura do recorte, para conferir a leitura. */
function Thumbnail({ image }: { image: Blob }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const next = URL.createObjectURL(image);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [image]);
  return (
    <div className="border-b border-border bg-surface-muted p-3">
      {url && <img src={url} alt="Recorte da equação" className="max-h-28 max-w-full" />}
    </div>
  );
}

interface CropProps {
  crop: Crop;
  classroomId: string;
  exerciseId: string | null;
  attachmentId: string;
  onClose: () => void;
  onSaved: (graph: SavedGraph) => void;
}

interface Reading {
  result: OcrResult | null;
  notes: string[];
  canRetry: boolean;
}

/** Recorte novo: lê a equação e abre o gráfico editável. */
export function CropDrawer(props: CropProps) {
  const { crop, onClose } = props;
  const [reading, setReading] = useState<Reading | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    readEquation(crop.image).then(
      (result) => active && setReading({ result, notes: readingNotes(result), canRetry: false }),
      // Sem leitura, o campo abre vazio: a pessoa ainda pode digitar a equação.
      (error: unknown) =>
        active &&
        setReading({ result: null, notes: [errorMessage(error)], canRetry: isTemporary(error) }),
    );
    return () => {
      active = false;
    };
  }, [crop, attempt]);

  function retry() {
    setReading(null);
    setAttempt((count) => count + 1);
  }

  return (
    <Panel title="Equação recortada" onClose={onClose}>
      <Thumbnail image={crop.image} />
      {reading ? (
        <CropForm
          {...props}
          rawLatex={reading.result?.raw_latex ?? null}
          notes={reading.notes}
          onRetry={reading.canRetry ? retry : null}
        />
      ) : (
        <Loading label="Lendo equação…" />
      )}
    </Panel>
  );
}

interface CropFormProps extends CropProps {
  rawLatex: string | null;
  notes: string[];
  onRetry: (() => void) | null;
}

function CropForm(props: CropFormProps) {
  const { crop, classroomId, exerciseId, attachmentId, rawLatex, notes, onRetry, onSaved } = props;
  const lab = useLaboratory({ latex: rawLatex ?? "" });
  const [title, setTitle] = useState(`Equação da página ${crop.page}`);
  const { pending, error, run } = useAction();
  const canSave = lab.status === "ready" && lab.figure !== null;

  function submit(event: FormEvent) {
    event.preventDefault();
    const { figure } = lab;
    if (!figure || !canSave) return;
    void run(async () => {
      const png = await figureToPng(figure, { width: 640, height: 400, scale: 2 });
      const { params, viewConfig } = graphConfigOf(lab.snapshot);
      onSaved(
        await saveGraph(classroomId, {
          title,
          confirmed_latex: lab.snapshot.latex,
          params,
          viewConfig,
          exerciseId,
          snapshot: dataUrlToBlob(png),
          anchor: { attachmentId, page: crop.page, rect: crop.rect, rawLatex },
        }),
      );
    });
  }

  return (
    <>
      {notes.length > 0 && (
        <div className="space-y-2 border-b border-border px-4 py-2 text-sm">
          <ul className="space-y-1">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
          {onRetry && (
            <Button size="sm" onClick={onRetry}>
              <RotateCcw size={14} aria-hidden="true" />
              Ler de novo
            </Button>
          )}
        </div>
      )}
      <LabBody lab={lab} />
      <form onSubmit={submit} className="space-y-3 border-t border-border p-4">
        <Field label="Nome do gráfico">
          <input
            required
            maxLength={160}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className={inputClass}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={!canSave || pending}>
          {pending ? "Salvando…" : "Salvar gráfico"}
        </Button>
      </form>
    </>
  );
}

interface GraphProps {
  graph: SavedGraph;
  canDelete: boolean;
  onClose: () => void;
  onDeleted: () => void;
  onOpenInStudio: () => void;
}

/** Gráfico salvo, reaberto a partir do pino. Os ajustes aqui são só exploração. */
export function GraphDrawer(props: GraphProps) {
  const { graph, canDelete, onClose, onDeleted, onOpenInStudio } = props;
  const lab = useLaboratory(snapshotOfGraph(graph));
  const { pending, error, run } = useAction();
  const [confirming, setConfirming] = useState(false);
  const confirmButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) confirmButton.current?.focus();
  }, [confirming]);

  return (
    <Panel title={graph.title} onClose={onClose}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
        <p className="text-sm text-muted">Salvo por {graph.author.name}</p>
        <Button onClick={onOpenInStudio}>
          <FlaskConical size={16} aria-hidden="true" />
          Abrir no Estúdio
        </Button>
      </div>
      <LabBody lab={lab} />
      {canDelete && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border p-4">
          {confirming ? (
            <>
              <span className="text-sm">Excluir para toda a turma?</span>
              <Button
                ref={confirmButton}
                variant="danger"
                disabled={pending}
                onClick={() =>
                  void run(async () => {
                    await deleteGraph(graph.id);
                    onDeleted();
                  })
                }
              >
                Excluir
              </Button>
              <Button onClick={() => setConfirming(false)}>Manter</Button>
            </>
          ) : (
            <Button onClick={() => setConfirming(true)}>
              <Trash2 size={16} aria-hidden="true" />
              Excluir gráfico
            </Button>
          )}
          <FormError message={error} />
        </div>
      )}
    </Panel>
  );
}
