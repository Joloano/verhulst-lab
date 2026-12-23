import { ChevronLeft, ChevronRight, Crop as CropIcon, Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Attachment, Classroom, User } from "../api/classrooms";
import { requestBlob } from "../api/client";
import { type CropRect, listAttachmentGraphs, type SavedGraph } from "../api/graphs";
import { Button } from "../ui/Button";
import { FormError } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { CropOverlay } from "./CropOverlay";
import { type Crop, CropDrawer, GraphDrawer } from "./EquationDrawer";
import { PageView } from "./PageView";
import { type DocumentSource, openDocument } from "./source";

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
/** Largura da página com zoom de 100% em telas grandes. */
const BASE_WIDTH = 820;
const PAGE_MARGIN = 32;

type Panel = { type: "crop"; crop: Crop } | { type: "graph"; id: string } | null;

interface Props {
  user: User;
  classroom: Classroom;
  attachment: Attachment;
  exerciseId: string | null;
  initialGraphId?: string | undefined;
  initialPage?: number | undefined;
  onOpenInStudio: (graph: SavedGraph) => void;
  onClose: () => void;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest("input, textarea, select, math-field, [contenteditable=true]") !== null;

const iconButton =
  "inline-flex size-9 items-center justify-center rounded hover:bg-surface-muted disabled:text-border pointer-coarse:size-11";

function useDocumentSource(attachment: Attachment) {
  const [source, setSource] = useState<DocumentSource | null>(null);
  const { data, error, reload } = useResource(attachment.id, async () =>
    openDocument(await requestBlob(`/attachments/${attachment.id}/file`), attachment.mime_type),
  );
  useEffect(() => {
    setSource(data);
    return () => data?.close();
  }, [data]);
  return { source, error, reload };
}

export function DocumentViewer(props: Props) {
  const { user, classroom, attachment, exerciseId, onOpenInStudio, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const cropCount = useRef(0);
  const { source, error, reload } = useDocumentSource(attachment);
  const graphs = useResource(`graphs:${attachment.id}`, () => listAttachmentGraphs(attachment.id));
  const [page, setPage] = useState(props.initialPage ?? 1);
  const [zoom, setZoom] = useState(1);
  const [available, setAvailable] = useState(BASE_WIDTH);
  const [cropping, setCropping] = useState(false);
  const [panel, setPanel] = useState<Panel>(
    props.initialGraphId ? { type: "graph", id: props.initialGraphId } : null,
  );
  const extraction = useAction();

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setAvailable(element.clientWidth - PAGE_MARGIN));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const toggleCrop = useCallback(() => {
    if (source) setCropping((active) => !active);
  }, [source]);

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || isTyping(event.target)) return;
      if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        toggleCrop();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [toggleCrop]);

  /** Esc desfaz uma camada por vez: recorte, painel e, por fim, o documento. */
  function goBack() {
    if (cropping) setCropping(false);
    else if (panel) setPanel(null);
    else onClose();
  }

  function selectRegion(rect: CropRect) {
    if (!source) return;
    setCropping(false);
    void extraction.run(async () => {
      const image = await source.crop(page, rect);
      cropCount.current += 1;
      setPanel({ type: "crop", crop: { id: cropCount.current, page, rect, image } });
    });
  }

  function changePage(next: number) {
    setPage(next);
    if (viewport.current) viewport.current.scrollTop = 0;
  }

  const pages = source?.pageCount ?? 1;
  const width = Math.max(160, Math.min(BASE_WIDTH, available) * zoom);
  const zoomIndex = ZOOMS.indexOf(zoom);
  const activeGraph =
    panel?.type === "graph" ? graphs.data?.find((graph) => graph.id === panel.id) : undefined;

  return (
    <dialog
      ref={dialog}
      aria-label={attachment.original_filename}
      onCancel={(event) => {
        event.preventDefault();
        goBack();
      }}
      className="m-0 size-full max-h-none max-w-none bg-board text-text open:flex open:flex-col"
    >
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-surface px-4 py-1">
        <button
          type="button"
          aria-label="Fechar documento"
          onClick={onClose}
          className={iconButton}
        >
          <X size={18} aria-hidden="true" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-sm font-medium">
          {attachment.original_filename}
        </h1>
        {pages > 1 && (
          <div className="flex items-center">
            <button
              type="button"
              aria-label="Página anterior"
              disabled={page <= 1}
              onClick={() => changePage(page - 1)}
              className={iconButton}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="num text-sm" aria-live="polite">
              {page} / {pages}
            </span>
            <button
              type="button"
              aria-label="Próxima página"
              disabled={page >= pages}
              onClick={() => changePage(page + 1)}
              className={iconButton}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="flex items-center">
          <button
            type="button"
            aria-label="Diminuir zoom"
            disabled={zoomIndex <= 0}
            onClick={() => setZoom(ZOOMS[zoomIndex - 1] ?? zoom)}
            className={iconButton}
          >
            <Minus size={16} aria-hidden="true" />
          </button>
          <span className="num w-12 text-center text-sm">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            aria-label="Aumentar zoom"
            disabled={zoomIndex >= ZOOMS.length - 1}
            onClick={() => setZoom(ZOOMS[zoomIndex + 1] ?? zoom)}
            className={iconButton}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>
        <Button
          variant="primary"
          aria-pressed={cropping}
          aria-keyshortcuts="S"
          disabled={!source}
          onClick={toggleCrop}
        >
          <CropIcon size={16} aria-hidden="true" />
          {cropping ? "Cancelar recorte" : "Recortar equação"}
          {!cropping && <kbd className="num hidden text-xs opacity-80 lg:inline">S</kbd>}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div ref={viewport} className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
          <p role="status" className="sr-only">
            {cropping ? "Arraste um retângulo sobre a equação. Esc cancela." : ""}
          </p>
          <div className="w-fit bg-surface px-2">
            <FormError message={extraction.error ?? graphs.error} />
          </div>
          {error ? (
            <LoadError message={error} onRetry={reload} />
          ) : source ? (
            <PageView
              source={source}
              page={page}
              width={width}
              pins={graphs.data?.filter((graph) => graph.source_page_number === page) ?? []}
              activePinId={activeGraph?.id ?? null}
              onPin={(graph) => setPanel({ type: "graph", id: graph.id })}
            >
              {cropping && <CropOverlay onSelect={selectRegion} />}
            </PageView>
          ) : (
            <Loading label="Abrindo documento…" />
          )}
        </div>
        {panel?.type === "crop" && (
          <CropDrawer
            key={panel.crop.id}
            crop={panel.crop}
            classroomId={classroom.id}
            exerciseId={exerciseId}
            attachmentId={attachment.id}
            onClose={() => setPanel(null)}
            onSaved={(graph) => {
              setPanel({ type: "graph", id: graph.id });
              graphs.reload();
            }}
          />
        )}
        {activeGraph && (
          <GraphDrawer
            key={activeGraph.id}
            graph={activeGraph}
            canDelete={activeGraph.author.id === user.id || classroom.professor.id === user.id}
            onClose={() => setPanel(null)}
            onOpenInStudio={() => onOpenInStudio(activeGraph)}
            onDeleted={() => {
              setPanel(null);
              graphs.reload();
            }}
          />
        )}
      </div>
    </dialog>
  );
}
