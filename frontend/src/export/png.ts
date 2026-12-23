import type { DiagnosticRow } from "../lab/Diagnostics";
import { figureToPng } from "../lab/Plot";
import { latexToSvg } from "../math/latex";
import { COLORS, FONT_MONO, FONT_SANS } from "../theme";
import type { Report } from "./report";

const SCALE = 2;
const WIDTH = 900;
const PADDING = 32;
const INNER = WIDTH - 2 * PADDING;
const CHART_HEIGHT = 440;
const LINE = 22;

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Falha ao montar a imagem"));
    image.src = source;
  });
}

async function equationImage(latex: string) {
  const svg = latexToSvg(latex);
  if (!svg) return null;
  const size = Math.min(22, INNER / svg.width);
  const width = svg.width * size;
  const height = svg.height * size;
  // Em <img> não há CSS herdado: é preciso fixar tamanho e cor.
  const markup = svg.markup
    .replace(/width="[^"]*"/, `width="${width * SCALE}"`)
    .replace(/height="[^"]*"/, `height="${height * SCALE}"`)
    .replaceAll("currentColor", COLORS.text);
  const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
  return { image, width, height };
}

/** Quebra os pares "nome = valor" em linhas que cabem no cartão. */
function wrapParameters(context: CanvasRenderingContext2D, rows: DiagnosticRow[]): string[] {
  const lines: string[] = [];
  for (const { label, value } of rows) {
    const item = `${label} = ${value}`;
    const last = lines.at(-1);
    const joined = last === undefined ? item : `${last}   ${item}`;
    if (last !== undefined && context.measureText(joined).width <= INNER) {
      lines[lines.length - 1] = joined;
    } else lines.push(item);
  }
  return lines;
}

/** Cartão técnico em 2x: título, equação, parâmetros e gráfico. */
export async function reportToPng(report: Report): Promise<Blob> {
  const [equation, chart] = await Promise.all([
    equationImage(report.latex),
    figureToPng(report.figure, { width: INNER, height: CHART_HEIGHT, scale: SCALE }).then(loadImage),
  ]);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas indisponível neste navegador");

  const mono = `14px ${FONT_MONO}`;
  context.font = mono;
  const parameters = wrapParameters(context, report.parameters);
  const equationHeight = equation?.height ?? LINE;
  const height =
    PADDING + 34 + equationHeight + 20 + parameters.length * LINE + 12 + CHART_HEIGHT + PADDING;

  canvas.width = WIDTH * SCALE;
  canvas.height = Math.ceil(height) * SCALE;
  context.scale(SCALE, SCALE);
  context.fillStyle = COLORS.surface;
  context.fillRect(0, 0, WIDTH, height);
  context.strokeStyle = COLORS.border;
  context.strokeRect(0.5, 0.5, WIDTH - 1, Math.ceil(height) - 1);

  let y = PADDING;
  context.textBaseline = "top";
  context.fillStyle = COLORS.text;
  context.font = `600 18px ${FONT_SANS}`;
  context.fillText(report.title, PADDING, y, INNER);
  y += 34;
  if (equation) context.drawImage(equation.image, PADDING, y, equation.width, equation.height);
  else context.fillText(report.latex, PADDING, y, INNER);
  y += equationHeight + 20;
  context.font = mono;
  context.fillStyle = COLORS.muted;
  for (const line of parameters) {
    context.fillText(line, PADDING, y, INNER);
    y += LINE;
  }
  context.drawImage(chart, PADDING, y + 12, INNER, CHART_HEIGHT);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Falha ao gerar o PNG"))),
      "image/png",
    );
  });
}
