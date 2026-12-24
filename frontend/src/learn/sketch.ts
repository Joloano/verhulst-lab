import type { PredictionSpace } from "./types";

/** Instantes guardados de cada previsão, qualquer que seja o percurso. */
const SAMPLES = 41;

export type Drawing = (number | null)[];
export const EMPTY_DRAWING: Drawing = Array.from({ length: SAMPLES }, () => null);

export const timesOf = ({ tMax }: PredictionSpace) =>
  EMPTY_DRAWING.map((_, i) => (i * tMax) / (SAMPLES - 1));

/** Liga dois pontos do traço, preenchendo os instantes que o ponteiro pulou. */
export function drawSegment(
  drawing: Drawing,
  tMax: number,
  from: { t: number; y: number },
  to: { t: number; y: number },
): Drawing {
  const index = (t: number) => Math.round((t / tMax) * (SAMPLES - 1));
  const [a, b] = [index(from.t), index(to.t)];
  const next = [...drawing];
  const count = Math.max(1, Math.abs(b - a));
  for (let i = 0; i <= count; i += 1) {
    const part = i / count;
    next[Math.round(a + (b - a) * part)] = from.y + (to.y - from.y) * part;
  }
  return next;
}

export const coverage = (drawing: Drawing) =>
  drawing.filter((value) => value !== null).length / drawing.length;

/** Completa as falhas do traço por interpolação; as pontas repetem o valor mais próximo. */
export function completeDrawing(drawing: Drawing): number[] {
  const known = drawing.flatMap((value, i) => (value === null ? [] : [{ i, value }]));
  return drawing.map((value, i) => {
    if (value !== null) return value;
    const before = known.findLast((point) => point.i < i);
    const after = known.find((point) => point.i > i);
    if (before && after) {
      const part = (i - before.i) / (after.i - before.i);
      return before.value + (after.value - before.value) * part;
    }
    return (before ?? after)?.value ?? 0;
  });
}

const isNumbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((item) => typeof item === "number" && Number.isFinite(item));

export function readDrawing(answer: unknown): number[] | null {
  if (typeof answer !== "object" || answer === null || !("points" in answer)) return null;
  const { points } = answer;
  return isNumbers(points) && points.length === SAMPLES ? points : null;
}

/** Quantos dados restaram depois de cada lançamento, começando por todos. */
export function readThrows(answer: unknown): number[] | null {
  if (typeof answer !== "object" || answer === null || !("left" in answer)) return null;
  const { left } = answer;
  return isNumbers(left) && left.length > 1 ? left : null;
}

export function readText(answer: unknown): string {
  return typeof answer === "object" && answer !== null && "text" in answer
    ? String(answer.text)
    : "";
}
