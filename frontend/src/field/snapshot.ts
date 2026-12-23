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

const positive = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;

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
  };
}
