import type * as PlotlyModule from "plotly.js-basic-dist-min";
import { useEffect, useRef, useState } from "react";

import type { Figure } from "./figure";
import { drawPreview } from "./preview";

type Plotly = typeof PlotlyModule;

let loading: Promise<Plotly> | null = null;
/** O Plotly tem alguns megabytes; só é baixado quando há um gráfico. */
export function loadPlotly(): Promise<Plotly> {
  loading ??= import("plotly.js-basic-dist-min").then(
    (module) => (module as { default?: unknown }).default as Plotly | undefined ?? module,
  );
  return loading;
}

/** Sem mudanças por este tempo, o Plotly faz o desenho definitivo. */
const SETTLE_MS = 120;

/** Elemento já desenhado. `_size` são as margens finais, que a API pública não informa. */
type PlotlyElement = HTMLElement & {
  layout?: Figure["layout"];
  _fullLayout?: { _size?: Record<"l" | "r" | "t" | "b", number> };
};

type Ranges = Record<"x" | "y", [number, number]>;
/** Copia os intervalos: o Plotly altera o objeto de layout quando a pessoa dá zoom. */
const rangesOf = (layout: Figure["layout"]): Ranges => ({
  x: [...(layout.xaxis?.range ?? [0, 1])] as [number, number],
  y: [...(layout.yaxis?.range ?? [0, 1])] as [number, number],
});

const CONFIG = { displaylogo: false, displayModeBar: false } as const;

interface Props {
  figure: Figure;
  label: string;
  /** Desligue quando a tela já identifica as curvas: medir a legenda pesa em cada quadro. */
  legend?: boolean;
}

export function Plot({ figure, label, legend = true }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [plotly, setPlotly] = useState<Plotly | null>(null);
  const size = useRef<{ width: number; height: number } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  /** O que está no Plotly: a vista e os intervalos pedidos a ele. */
  const drawn = useRef<{ revision: unknown; ranges: Ranges } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    loadPlotly().then(
      (module) => active && setPlotly(() => module),
      () => {
        loading = null;
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const element = host.current;
    if (!plotly || !element) return;
    const drawFinal = () => {
      const ranges = rangesOf(figure.layout);
      const layout = {
        ...figure.layout,
        ...(legend ? {} : { showlegend: false }),
        // Com o tamanho explícito, o Plotly não relê o estilo da página a cada quadro.
        ...(size.current && { autosize: false, ...size.current }),
      };
      void plotly.react(element, figure.data, layout, CONFIG);
      drawn.current = { revision: figure.layout.uirevision, ranges };
      if (canvas.current) canvas.current.hidden = true;
    };
    const preview = () => {
      const before = drawn.current;
      if (!before || !canvas.current || !size.current) return false;
      // Outra vista ou equação: não há o que aproveitar do desenho atual.
      if (before.revision !== figure.layout.uirevision) return false;
      const { layout, _fullLayout } = element as PlotlyElement;
      const used = _fullLayout?._size;
      if (!layout || !used) return false;
      const shown = rangesOf(layout);
      const wanted = rangesOf(figure.layout);
      // Como o Plotly: o limite que a figura não mudou mantém o zoom da pessoa.
      const visible = (axis: "x" | "y") =>
        wanted[axis].map((value, i) =>
          value === before.ranges[axis][i] ? shown[axis][i] : value,
        ) as [number, number];
      const area = {
        ...size.current,
        x: visible("x"),
        y: visible("y"),
        margin: { left: used.l, right: used.r, top: used.t, bottom: used.b },
      };
      if (!drawPreview(canvas.current, figure, area)) return false;
      canvas.current.hidden = false;
      return true;
    };
    let settle: ReturnType<typeof setTimeout> | undefined;
    // Um desenho por quadro, mesmo que o slider emita vários eventos.
    const frame = requestAnimationFrame(() => {
      if (preview()) settle = setTimeout(drawFinal, SETTLE_MS);
      else drawFinal();
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle);
    };
  }, [plotly, figure, legend]);

  useEffect(() => {
    const element = host.current;
    if (!plotly || !element) return;
    // Cobre também a volta de uma aba oculta, que não dispara `resize` na janela.
    const observer = new ResizeObserver(() => {
      const { offsetWidth: width, offsetHeight: height } = element;
      if (width === 0 || height === 0) return;
      size.current = { width, height };
      if (canvas.current) canvas.current.hidden = true;
      if (element.querySelector(".main-svg")) {
        void plotly.relayout(element, { autosize: false, width, height });
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      plotly.purge(element);
      drawn.current = null;
    };
  }, [plotly]);

  if (failed) return <p role="alert">Não foi possível carregar o gráfico. Recarregue a página.</p>;
  return (
    <div className="relative h-full min-h-80">
      {!plotly && <p className="absolute p-4 text-sm text-muted">Carregando gráfico…</p>}
      <div ref={host} role="img" aria-label={label} className="absolute inset-0 [contain:strict]" />
      <canvas
        ref={canvas}
        hidden
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
      />
    </div>
  );
}

export async function figureToPng(
  figure: Figure,
  size: { width: number; height: number; scale: number },
): Promise<string> {
  const plotly = await loadPlotly();
  return plotly.toImage({ data: figure.data, layout: figure.layout }, { format: "png", ...size });
}
