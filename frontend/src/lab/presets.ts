import type { LabSnapshot } from "./snapshot";

export interface Preset {
  id: string;
  name: string;
  note: string;
  latex: string;
  /** Como o parser do servidor normaliza `latex`. */
  rhs: string;
  overrides?: Partial<Pick<LabSnapshot, "y0" | "dt" | "tMax" | "values">>;
}

export const PRESETS: readonly Preset[] = [
  {
    id: "logistic",
    name: "Logística clássica",
    note: "Cresce mais rápido em P = K/2 e se aproxima da capacidade K.",
    latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)`,
    rhs: "r * P * (1 - P / K)",
  },
  {
    id: "harvest",
    name: "Colheita constante",
    note: "Acima de h = rK/4 os equilíbrios somem e a população colapsa.",
    latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)-h`,
    rhs: "r * P * (1 - P / K) - h",
    overrides: { y0: 30 },
  },
  {
    id: "seasonal",
    name: "Taxa sazonal",
    note: "P = K segue sendo equilíbrio: a sazonalidade só muda o ritmo da chegada, sem oscilar em torno de K.",
    latex: String.raw`\frac{dP}{dt}=r\left(1+a\sin\left(wt\right)\right)P\left(1-\frac{P}{K}\right)`,
    rhs: "r * (1 + a * sin(w * t)) * P * (1 - P / K)",
    overrides: { values: { a: 0.9, w: 2 } },
  },
  {
    id: "seasonal-capacity",
    name: "Capacidade sazonal",
    note: "P oscila em torno de K, atrasada em relação ao ambiente. Em regime, a média harmônica de P é K√(1 − a²).",
    latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K\left(1+a\sin\left(wt\right)\right)}\right)`,
    rhs: "r * P * (1 - P / (K * (1 + a * sin(w * t))))",
    overrides: { tMax: 40, dt: 0.1 },
  },
  {
    id: "gompertz",
    name: "Gompertz",
    note: "Usado para tumores; a inflexão ocorre em P = K/e, antes da logística.",
    latex: String.raw`\frac{dP}{dt}=rP\ln\left(\frac{K}{P}\right)`,
    rhs: "r * P * ln(K / P)",
  },
];
