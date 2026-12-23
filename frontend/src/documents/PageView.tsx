import { ChartLine } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { SavedGraph } from "../api/graphs";
import { stackIndexes } from "./geometry";
import type { DocumentSource } from "./source";

/** Diâmetro do pino (`size-6`), em pixels. */
const PIN_SIZE = 24;

interface Props {
  source: DocumentSource;
  page: number;
  /** Largura da página na tela, em pixels CSS. */
  width: number;
  pins: SavedGraph[];
  activePinId: string | null;
  onPin: (graph: SavedGraph) => void;
  children?: ReactNode;
}

export function PageView({ source, page, width, pins, activePinId, onPin, children }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<{ page: number; ratio: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    source.pageSize(page).then(
      (size) => active && setState({ page, ratio: size.height / size.width }),
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [source, page]);

  const ready = state?.page === page;
  useEffect(() => {
    const element = canvas.current;
    if (!ready || !element) return;
    const controller = new AbortController();
    source
      .render(page, element, Math.round(width * window.devicePixelRatio), controller.signal)
      .catch(() => !controller.signal.aborted && setFailed(true));
    return () => controller.abort();
  }, [source, page, width, ready]);

  if (failed) {
    return (
      <p role="alert" className="p-4 text-sm text-danger">
        Não foi possível mostrar esta página.
      </p>
    );
  }
  if (!ready) return null;
  const anchored = pins.flatMap((graph) =>
    graph.crop_rect ? [{ graph, rect: graph.crop_rect }] : [],
  );
  const stack = stackIndexes(
    anchored.map(({ rect }) => rect),
    { width, height: width * state.ratio },
    PIN_SIZE,
  );
  return (
    <div
      className="relative mx-auto border border-border bg-surface"
      style={{ width, height: width * state.ratio }}
    >
      {/* A chave evita que duas renderizações do PDF.js disputem o mesmo canvas. */}
      <canvas key={`${page}:${width}`} ref={canvas} className="absolute inset-0 size-full" />
      {anchored.map(({ graph, rect }, i) => (
        <button
          key={graph.id}
          type="button"
          aria-label={`Abrir gráfico: ${graph.title}`}
          title={graph.title}
          aria-pressed={graph.id === activePinId}
          onClick={() => onPin(graph)}
          style={{
            left: `${(rect.x + rect.w) * 100}%`,
            top: `${rect.y * 100}%`,
            marginLeft: -(stack[i] ?? 0) * (PIN_SIZE + 2),
          }}
          className="absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-accent bg-surface text-accent hover:bg-surface-muted aria-pressed:bg-accent aria-pressed:text-surface"
        >
          <ChartLine size={13} aria-hidden="true" />
        </button>
      ))}
      {children}
    </div>
  );
}
