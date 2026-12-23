import { lakeSolution } from "./check";

export const SKETCH = { tMax: 20, yMax: 150, samples: 41 } as const;
export const SKETCH_TIMES = Array.from(
  { length: SKETCH.samples },
  (_, i) => (i * SKETCH.tMax) / (SKETCH.samples - 1),
);

export type Drawing = (number | null)[];
export const EMPTY_DRAWING: Drawing = SKETCH_TIMES.map(() => null);

/** Liga dois pontos do traço, preenchendo os instantes que o ponteiro pulou. */
export function drawSegment(
  drawing: Drawing,
  from: { t: number; y: number },
  to: { t: number; y: number },
): Drawing {
  const index = (t: number) => Math.round((t / SKETCH.tMax) * (SKETCH.samples - 1));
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

/** Alternativa ao desenho, para quem usa teclado ou leitor de tela. */
export const SHAPES: readonly { id: string; label: string; f: (t: number) => number }[] = [
  { id: "reta", label: "Cresce sempre no mesmo ritmo", f: (t) => 10 + 5 * t },
  { id: "acelera", label: "Cresce cada vez mais rápido", f: (t) => 10 * Math.exp(0.135 * t) },
  {
    id: "desacelera",
    label: "Cresce rápido e vai desacelerando",
    f: (t) => 100 - 90 * Math.exp(-t / 4),
  },
  { id: "s", label: "Começa devagar, acelera e depois para", f: lakeSolution },
  { id: "oscila", label: "Sobe e desce", f: (t) => 60 - 50 * Math.cos(t / 1.6) },
  {
    id: "cai",
    label: "Cresce e depois diminui",
    f: (t) => 10 + 90 * Math.exp(-((t - 9) ** 2) / 18),
  },
];

export function readDrawing(answer: unknown): number[] | null {
  if (typeof answer !== "object" || answer === null || !("points" in answer)) return null;
  const { points } = answer;
  return Array.isArray(points) &&
    points.length === SKETCH.samples &&
    points.every((value) => typeof value === "number" && Number.isFinite(value))
    ? (points as number[])
    : null;
}

export function readText(answer: unknown): string {
  return typeof answer === "object" && answer !== null && "text" in answer
    ? String(answer.text)
    : "";
}
