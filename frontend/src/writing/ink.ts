import { COLORS } from "../theme";

export interface Point {
  x: number;
  y: number;
}
export type Stroke = readonly Point[];

const INK_WIDTH = 3;
const PADDING = 24;
/** Ampliação da imagem enviada, para o leitor distinguir índices e expoentes. */
const SCALE = 2;

export function drawInk(context: CanvasRenderingContext2D, strokes: readonly Stroke[]): void {
  context.strokeStyle = COLORS.text;
  context.fillStyle = COLORS.text;
  context.lineWidth = INK_WIDTH;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const stroke of strokes) {
    const [first, ...rest] = stroke;
    if (!first) continue;
    context.beginPath();
    if (rest.length === 0) {
      // Um toque só: o ponto de uma multiplicação ou de um decimal.
      context.arc(first.x, first.y, INK_WIDTH * 0.8, 0, 2 * Math.PI);
      context.fill();
      continue;
    }
    context.moveTo(first.x, first.y);
    for (const { x, y } of rest) context.lineTo(x, y);
    context.stroke();
  }
}

/** Retângulo que contém os traços, com margem. */
export function inkBounds(strokes: readonly Stroke[]) {
  const points = strokes.flat();
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const low = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity) - PADDING;
  const high = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity) + PADDING;
  const [left, top] = [low(xs), low(ys)];
  return { left, top, width: high(xs) - left, height: high(ys) - top };
}

/** Só o que foi escrito, em preto sobre branco. */
export function inkToPng(strokes: readonly Stroke[]): Promise<Blob> {
  const { left, top, width, height } = inkBounds(strokes);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * SCALE);
  canvas.height = Math.ceil(height * SCALE);
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("Canvas indisponível neste navegador"));
  context.fillStyle = COLORS.surface;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.scale(SCALE, SCALE);
  context.translate(-left, -top);
  drawInk(context, strokes);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Falha ao gerar a imagem"))),
      "image/png",
    );
  });
}
