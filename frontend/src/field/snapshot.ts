import type { Ends, FieldModel } from "../engine/pde";

export const SHAPES = [
  { id: "constant", label: "Toda igual" },
  { id: "half", label: "Só a metade esquerda" },
  { id: "peak", label: "Um bico" },
  { id: "sine", label: "Um seno" },
  { id: "custom", label: "Escrever f(x)" },
] as const;
export type Shape = (typeof SHAPES)[number]["id"];

/** Estado de um estudo de calor ou de corda: basta para reabri-lo. */
export interface FieldSnapshot {
  model: FieldModel;
  ends: Ends;
  shape: Shape;
  /** Posição do bico, como fração do comprimento. */
  peak: number;
  height: number;
  /** Fórmula de f(x), quando `shape` é `custom`. */
  latex: string;
  length: number;
  /** Difusividade, no calor; velocidade da onda, na corda. */
  speed: number;
  tMax: number;
  /** Termos somados da série de Fourier. */
  terms: number;
  /** Razão da malha numérica. */
  ratio: number;
  /** Instantes da figura, além do início; vazio enquanto a pessoa não escolhe. */
  instants: number[];
}

export const HEAT: FieldSnapshot = {
  model: "heat",
  ends: "fixed",
  shape: "constant",
  peak: 0.5,
  height: 100,
  latex: "f(x)=x(L-x)",
  length: 40,
  speed: 1.14,
  tMax: 400,
  terms: 20,
  ratio: 0.4,
  instants: [],
};

export const WAVE: FieldSnapshot = {
  ...HEAT,
  model: "wave",
  shape: "peak",
  height: 1,
  length: 0.65,
  speed: 0.286,
  tMax: 9.1,
  ratio: 1,
};

export const EQUATIONS = {
  heat: String.raw`\frac{\partial u}{\partial t}=\alpha\frac{\partial^2 u}{\partial x^2}`,
  wave: String.raw`\frac{\partial^2 u}{\partial t^2}=c^2\frac{\partial^2 u}{\partial x^2}`,
} as const;

/** Quantos instantes a figura sobrepõe ao inicial. */
export const FIGURE_INSTANTS = 3;

/** Instantes que mostram o fenômeno: a barra que esfria, ou a corda que vai até o outro lado. */
export function instantsOf({ model, instants, length, speed, tMax }: FieldSnapshot): number[] {
  if (instants.length > 0) return [...new Set(instants)].sort((a, b) => a - b);
  // Em meio período, L/c, a corda chega à forma oposta. O calor muda mais no começo.
  const end = model === "wave" ? Math.min(length / speed, tMax) : tMax;
  const parts = model === "wave" ? [1 / 4, 1 / 2, 1] : [1 / 16, 1 / 4, 1];
  return parts.map((part) => Number((end * part).toPrecision(3)));
}

const positive = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;

const isInstant = (value: unknown): value is number => positive(value, 0) > 0;

/** Lê o estudo guardado em `params_json.field`; `null` se não for um deles. */
export function restoreField(params: unknown): FieldSnapshot | null {
  if (typeof params !== "object" || params === null || !("field" in params)) return null;
  const source = params.field as Partial<Record<keyof FieldSnapshot, unknown>> | null;
  if (typeof source !== "object" || source === null) return null;
  const base = source.model === "wave" ? WAVE : HEAT;
  return {
    model: base.model,
    ends: source.ends === "insulated" && base.model === "heat" ? "insulated" : "fixed",
    shape: SHAPES.find(({ id }) => id === source.shape)?.id ?? base.shape,
    peak: Math.min(0.95, Math.max(0.05, positive(source.peak, base.peak))),
    height: positive(source.height, base.height),
    latex: typeof source.latex === "string" ? source.latex.slice(0, 500) : base.latex,
    length: positive(source.length, base.length),
    speed: positive(source.speed, base.speed),
    tMax: positive(source.tMax, base.tMax),
    terms: Math.min(50, Math.max(1, Math.round(positive(source.terms, base.terms)))),
    ratio: Math.min(1.2, positive(source.ratio, base.ratio)),
    instants: Array.isArray(source.instants)
      ? source.instants.filter(isInstant).slice(0, FIGURE_INSTANTS)
      : [],
  };
}
