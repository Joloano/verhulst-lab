/**
 * Desenho leve do gráfico em canvas, usado só enquanto um controle é arrastado: refazer eixos e
 * textos no Plotly leva dezenas de milissegundos. Imita as figuras de `figure.ts`, e apenas elas.
 */
import { COLORS, FONT_SANS } from "../theme";
import type { Figure } from "./figure";

type Range = readonly [number, number];
export interface PreviewArea {
  width: number;
  height: number;
  /** Intervalos visíveis; diferem dos da figura quando a pessoa deu zoom. */
  x: Range;
  y: Range;
  /** Margens em uso; a legenda pode aumentar a de cima. */
  margin: { left: number; right: number; top: number; bottom: number };
}

/** O que `figure.ts` usa dos traços do Plotly, cujos tipos são muito mais amplos. */
interface Trace {
  mode: string;
  x: (number | null)[];
  y: (number | null)[];
  text?: string[];
  textposition?: string;
  line?: { color: string; width: number; dash?: string };
  marker?: {
    symbol?: string | string[];
    size: number;
    color?: string;
    line?: { color: string; width: number };
  };
}

/** Faixas dos títulos dos eixos: não mudam no arraste e continuam vindo do Plotly. */
const TITLE = { left: 22, bottom: 22 };

/** Mesma regra do Plotly: passos de 1, 2 ou 5 vezes uma potência de dez. */
export function ticks([low, high]: Range, length: number, spacing: number): number[] {
  const count = Math.min(9, Math.max(4, length / spacing)) + 1;
  const rough = (high - low) / count;
  if (!(rough > 0) || !Number.isFinite(rough)) return [];
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = base * ([2, 5, 10].find((factor) => factor >= rough / base) ?? 10);
  const first = Math.ceil(low / step - 1e-9);
  const last = Math.floor(high / step + 1e-9);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

const number = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 6 });
const label = (value: number) => number.format(value === 0 ? 0 : value).replace("-", "−");

function drawMarker(
  ctx: CanvasRenderingContext2D,
  symbol: string,
  px: number,
  py: number,
  { size, color, line }: NonNullable<Trace["marker"]>,
) {
  const r = size / 2;
  ctx.beginPath();
  if (symbol.startsWith("circle")) {
    ctx.arc(px, py, r, 0, 2 * Math.PI);
  } else if (symbol.startsWith("diamond")) {
    const d = r * 1.3;
    ctx.moveTo(px + d, py);
    ctx.lineTo(px, py - d);
    ctx.lineTo(px - d, py);
    ctx.lineTo(px, py + d);
    ctx.closePath();
  } else if (symbol.startsWith("triangle")) {
    const side = symbol === "triangle-right" ? 1 : -1;
    ctx.moveTo(px + side * r, py);
    ctx.lineTo(px - (side * r) / 2, py - (r * 2) / Math.sqrt(3));
    ctx.lineTo(px - (side * r) / 2, py + (r * 2) / Math.sqrt(3));
    ctx.closePath();
  } else {
    ctx.moveTo(px - r, py - r);
    ctx.lineTo(px + r, py + r);
    ctx.moveTo(px + r, py - r);
    ctx.lineTo(px - r, py + r);
  }
  if (color && !symbol.endsWith("-open")) {
    ctx.fillStyle = color;
    ctx.fill();
  }
  if (line) {
    ctx.strokeStyle = line.color;
    ctx.lineWidth = line.width;
    ctx.stroke();
  }
}

function drawTrace(
  ctx: CanvasRenderingContext2D,
  trace: Trace,
  toX: (value: number) => number,
  toY: (value: number) => number,
) {
  const { line, marker, text } = trace;
  if (line && trace.mode.includes("lines")) {
    ctx.beginPath();
    let drawing = false;
    trace.x.forEach((x, i) => {
      const y = trace.y[i];
      if (x === null || y == null || !Number.isFinite(y)) {
        drawing = false;
        return;
      }
      if (drawing) ctx.lineTo(toX(x), toY(y));
      else ctx.moveTo(toX(x), toY(y));
      drawing = true;
    });
    ctx.strokeStyle = line.color;
    ctx.lineWidth = line.width;
    ctx.setLineDash(line.dash === "dash" ? [9, 9] : []);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (!marker || !trace.mode.includes("markers")) return;
  trace.x.forEach((x, i) => {
    const y = trace.y[i];
    if (x === null || y == null || !Number.isFinite(y)) return;
    const symbol = Array.isArray(marker.symbol) ? marker.symbol[i] : marker.symbol;
    drawMarker(ctx, symbol ?? "circle", toX(x), toY(y), marker);
    const caption = text?.[i];
    if (!caption) return;
    const [vertical, side] = (trace.textposition ?? "top center").split(" ");
    ctx.textAlign = side === "left" ? "right" : side === "right" ? "left" : "center";
    ctx.textBaseline = vertical === "bottom" ? "top" : "bottom";
    const shift = side === "left" ? -4 : side === "right" ? 4 : 0;
    ctx.fillStyle = COLORS.text;
    const gap = marker.size / 2 + 3;
    ctx.fillText(caption, toX(x) + shift, toY(y) + (vertical === "bottom" ? gap : -gap));
  });
}

/** Devolve `false` se o navegador não oferece canvas. */
export function drawPreview(canvas: HTMLCanvasElement, figure: Figure, area: PreviewArea): boolean {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const { width, height } = area;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.scale(ratio, ratio);

  const plot = {
    left: area.margin.left,
    top: area.margin.top,
    right: width - area.margin.right,
    bottom: height - area.margin.bottom,
  };
  const across = plot.right - plot.left;
  const down = plot.bottom - plot.top;
  const toX = (value: number) => plot.left + ((value - area.x[0]) / (area.x[1] - area.x[0])) * across;
  const toY = (value: number) => plot.bottom - ((value - area.y[0]) / (area.y[1] - area.y[0])) * down;
  const crisp = (value: number) => Math.round(value) + 0.5;
  const segment = (x1: number, y1: number, x2: number, y2: number, color: string) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.stroke();
  };

  // Cobre o gráfico anterior, deixando à mostra a legenda e os títulos dos eixos.
  ctx.fillStyle = COLORS.surface;
  ctx.fillRect(TITLE.left, plot.top - 6, width - TITLE.left, height - TITLE.bottom - plot.top + 6);

  ctx.font = `12px ${FONT_SANS}`;
  ctx.lineWidth = 1;
  for (const value of ticks(area.x, across, 80)) {
    const px = crisp(toX(value));
    segment(px, plot.top, px, plot.bottom, value === 0 ? COLORS.muted : COLORS.surfaceMuted);
    segment(px, plot.bottom, px, plot.bottom + 5, COLORS.border);
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText(label(value), px, plot.bottom + 11);
  }
  for (const value of ticks(area.y, down, 40)) {
    const py = crisp(toY(value));
    segment(plot.left, py, plot.right, py, value === 0 ? COLORS.muted : COLORS.surfaceMuted);
    segment(plot.left - 5, py, plot.left, py, COLORS.border);
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    ctx.fillText(label(value), plot.left - 8, py);
  }
  segment(crisp(plot.left), plot.top, crisp(plot.left), plot.bottom, COLORS.border);
  segment(plot.left, crisp(plot.bottom), plot.right, crisp(plot.bottom), COLORS.border);

  ctx.save();
  ctx.beginPath();
  ctx.rect(plot.left, plot.top, across, down);
  ctx.clip();
  ctx.lineJoin = "round";
  for (const trace of figure.data as unknown as Trace[]) drawTrace(ctx, trace, toX, toY);
  ctx.restore();
  return true;
}
