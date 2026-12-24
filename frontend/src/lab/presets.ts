import type { LabSnapshot } from "./snapshot";

export interface Preset {
  id: string;
  name: string;
  note: string;
  latex: string;
  /** Como o parser do servidor normaliza `latex`. */
  rhs: string;
  /** O que cada letra quer dizer neste modelo. */
  meanings: Record<string, string>;
  /** Valores de exemplo. Não use os que um problema pronto pede para encontrar. */
  overrides?: Partial<Pick<LabSnapshot, "y0" | "v0" | "dt" | "tMax" | "values">>;
}

export const PRESETS: readonly Preset[] = [
  {
    id: "logistic",
    name: "Logística clássica",
    note: "Cresce mais rápido em P = K/2 e se aproxima da capacidade K.",
    latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)`,
    rhs: "r * P * (1 - P / K)",
    meanings: { r: "taxa de crescimento", K: "capacidade" },
  },
  {
    id: "harvest",
    name: "Colheita constante",
    note: "Acima de h = rK/4 os equilíbrios somem e a população colapsa.",
    latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K}\right)-h`,
    rhs: "r * P * (1 - P / K) - h",
    meanings: { r: "taxa de crescimento", K: "capacidade", h: "colheita" },
    overrides: { y0: 30 },
  },
  {
    id: "seasonal",
    name: "Taxa sazonal",
    note: "P = K segue sendo equilíbrio: a sazonalidade só muda o ritmo da chegada, sem oscilar em torno de K.",
    latex: String.raw`\frac{dP}{dt}=r\left(1+a\sin\left(wt\right)\right)P\left(1-\frac{P}{K}\right)`,
    rhs: "r * (1 + a * sin(w * t)) * P * (1 - P / K)",
    meanings: { r: "taxa de crescimento", K: "capacidade", a: "força da sazonalidade", w: "frequência" },
    overrides: { values: { a: 0.9, w: 2 } },
  },
  {
    id: "seasonal-capacity",
    name: "Capacidade sazonal",
    note: "P oscila em torno de K, atrasada em relação ao ambiente. Em regime, a média harmônica de P é K√(1 − a²).",
    latex: String.raw`\frac{dP}{dt}=rP\left(1-\frac{P}{K\left(1+a\sin\left(wt\right)\right)}\right)`,
    rhs: "r * P * (1 - P / (K * (1 + a * sin(w * t))))",
    meanings: { r: "taxa de crescimento", K: "capacidade", a: "força da sazonalidade", w: "frequência" },
    overrides: { tMax: 40, dt: 0.1 },
  },
  {
    id: "gompertz",
    name: "Gompertz",
    note: "Usado para tumores; a inflexão ocorre em P = K/e, antes da logística.",
    latex: String.raw`\frac{dP}{dt}=rP\ln\left(\frac{K}{P}\right)`,
    rhs: "r * P * ln(K / P)",
    meanings: { r: "taxa de crescimento", K: "capacidade" },
  },
  {
    id: "decay",
    name: "Decaimento radioativo",
    note: "A cada meia-vida, ln 2 / k, resta metade da substância.",
    latex: String.raw`\frac{dN}{dt}=-kN`,
    rhs: "-k * N",
    meanings: { k: "constante de decaimento" },
    overrides: { values: { k: 0.2 }, y0: 100, dt: 0.5, tMax: 20 },
  },
  {
    id: "cooling",
    name: "Lei do resfriamento de Newton",
    note: "Esfria mais depressa quanto maior a diferença para o ambiente, A.",
    latex: String.raw`\frac{dT}{dt}=-k\left(T-A\right)`,
    rhs: "-k * (T - A)",
    meanings: { k: "troca de calor", A: "temperatura ambiente" },
    overrides: { values: { k: 0.1, A: 20 }, y0: 90, dt: 1, tMax: 60 },
  },
  {
    id: "reaction",
    name: "Reação química de segunda ordem",
    note: "A reação para quando se esgota o reagente em menor quantidade.",
    latex: String.raw`\frac{dX}{dt}=k\left(a-X\right)\left(b-X\right)`,
    rhs: "k * (a - X) * (b - X)",
    meanings: { k: "constante da reação", a: "quantidade de A", b: "quantidade de B" },
    overrides: { values: { k: 0.02, a: 100, b: 60 }, y0: 0, dt: 0.05, tMax: 4 },
  },
  {
    id: "mixing",
    name: "Mistura em um tanque",
    note: "Entra cv por minuto e sai vQ/V: o sal tende a cV.",
    latex: String.raw`\frac{dQ}{dt}=cv-\frac{v}{V}Q`,
    rhs: "c * v - v / V * Q",
    meanings: { c: "concentração que entra", v: "vazão", V: "volume do tanque" },
    overrides: { values: { c: 2, v: 5, V: 100 }, y0: 0, dt: 1, tMax: 100 },
  },
  {
    id: "circuit",
    name: "Circuito RL",
    note: "A corrente tende a E/R, com constante de tempo L/R.",
    latex: String.raw`\frac{dI}{dt}=\frac{E-RI}{L}`,
    rhs: "(E - R * I) / L",
    meanings: { E: "tensão da fonte", R: "resistência", L: "indutância" },
    overrides: { values: { E: 12, R: 4, L: 2 }, y0: 0, dt: 0.05, tMax: 4 },
  },
  {
    id: "fall",
    name: "Queda com resistência do ar",
    note: "O peso e a resistência se equilibram na velocidade terminal, mg/k.",
    latex: String.raw`\frac{dv}{dt}=g-\frac{k}{m}v`,
    rhs: "g - k / m * v",
    meanings: { g: "gravidade", k: "resistência do ar", m: "massa" },
    overrides: { values: { g: 9.8, k: 12, m: 80 }, y0: 0, dt: 0.5, tMax: 40 },
  },
  {
    id: "spring",
    name: "Massa e mola, com atrito",
    note: "Sem atrito (b = 0), oscila para sempre; a partir de b = 2√(mk), deixa de oscilar.",
    latex: String.raw`m\frac{d^{2}x}{dt^{2}}+b\frac{dx}{dt}+kx=0`,
    rhs: "(-b * x_dot - k * x) / m",
    meanings: { m: "massa", b: "atrito", k: "rigidez da mola" },
    overrides: { values: { m: 2, b: 2, k: 50 }, y0: 10, dt: 0.02, tMax: 6 },
  },
  {
    id: "forced",
    name: "Vibração forçada e ressonância",
    note: "Sem atrito, com w = √(k/m), a oscilação cresce sem limite.",
    latex: String.raw`m\frac{d^{2}x}{dt^{2}}+b\frac{dx}{dt}+kx=F\cos\left(wt\right)`,
    rhs: "(F * cos(w * t) - b * x_dot - k * x) / m",
    meanings: {
      m: "massa",
      b: "atrito",
      k: "rigidez",
      F: "intensidade da força",
      w: "frequência da força",
    },
    overrides: { values: { m: 1, b: 0, k: 4, F: 1, w: 2 }, y0: 0, dt: 0.02, tMax: 30 },
  },
  {
    id: "pendulum",
    name: "Pêndulo",
    note: "u é o ângulo, em radianos. Só em ângulos pequenos o período não depende da amplitude.",
    latex: String.raw`\frac{d^{2}u}{dt^{2}}=-\frac{g}{L}\sin u`,
    rhs: "-g / L * sin(u)",
    meanings: { g: "gravidade", L: "comprimento" },
    overrides: { values: { g: 9.8, L: 1 }, y0: 0.2, dt: 0.01, tMax: 10 },
  },
];
