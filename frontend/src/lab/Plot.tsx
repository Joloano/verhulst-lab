import type * as PlotlyModule from "plotly.js-basic-dist-min";
import { useEffect, useRef, useState } from "react";

import type { Figure } from "./figure";

type Plotly = typeof PlotlyModule;

let loading: Promise<Plotly> | null = null;
/** O Plotly tem alguns megabytes; só é baixado quando há um gráfico. */
export function loadPlotly(): Promise<Plotly> {
  loading ??= import("plotly.js-basic-dist-min").then(
    (module) => (module as { default?: unknown }).default as Plotly | undefined ?? module,
  );
  return loading;
}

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
    // Um desenho por quadro, mesmo que o slider emita vários eventos.
    const frame = requestAnimationFrame(() => {
      const layout = {
        ...figure.layout,
        ...(legend ? {} : { showlegend: false }),
        // Com o tamanho explícito, o Plotly não relê o estilo da página a cada quadro.
        ...(size.current && { autosize: false, ...size.current }),
      };
      void plotly.react(element, figure.data, layout, CONFIG);
    });
    return () => cancelAnimationFrame(frame);
  }, [plotly, figure, legend]);

  useEffect(() => {
    const element = host.current;
    if (!plotly || !element) return;
    // Cobre também a volta de uma aba oculta, que não dispara `resize` na janela.
    const observer = new ResizeObserver(() => {
      const { offsetWidth: width, offsetHeight: height } = element;
      if (width === 0 || height === 0) return;
      size.current = { width, height };
      if (element.querySelector(".main-svg")) {
        void plotly.relayout(element, { autosize: false, width, height });
      }
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      plotly.purge(element);
    };
  }, [plotly]);

  if (failed) return <p role="alert">Não foi possível carregar o gráfico. Recarregue a página.</p>;
  return (
    <div className="relative h-full min-h-80">
      {!plotly && <p className="absolute p-4 text-sm text-muted">Carregando gráfico…</p>}
      <div ref={host} role="img" aria-label={label} className="absolute inset-0 [contain:strict]" />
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
