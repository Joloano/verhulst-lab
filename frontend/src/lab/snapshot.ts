import { isSystem } from "./system";

export type View = "evolution" | "phase" | "field";
export type Curve = "analytic" | "rk4" | "euler";

/** Estado serializável de um gráfico: basta para reabri-lo. */
export interface LabSnapshot {
  latex: string;
  values: Record<string, number>;
  y0: number;
  /** Velocidade inicial, na segunda ordem, ou valor inicial da segunda função de um sistema. */
  v0: number;
  dt: number;
  tMax: number;
  view: View;
  curves: Record<Curve, boolean>;
}

export const DEFAULT_SNAPSHOT: LabSnapshot = {
  latex: "",
  values: {},
  y0: 10,
  v0: 0,
  dt: 0.5,
  tMax: 20,
  view: "evolution",
  curves: { analytic: true, rk4: true, euler: true },
};

/**
 * O estado de quem acabou de escrever a equação. Em um sistema, as duas funções partem de valores
 * pequenos: com 10 e 10, um produto como xy muda rápido demais para o passo comum.
 */
export const startingSnapshot = (latex: string): LabSnapshot => ({
  ...DEFAULT_SNAPSHOT,
  latex,
  ...(isSystem(latex) ? { y0: 2, v0: 1, dt: 0.05 } : {}),
});

/** Muda o estado. O que a pessoa não escolheu acompanha a troca entre uma equação e um sistema. */
export function changed(current: LabSnapshot, change: Partial<LabSnapshot>): LabSnapshot {
  const next = { ...current, ...change };
  if (isSystem(next.latex) === isSystem(current.latex)) return next;
  const [before, after] = [startingSnapshot(current.latex), startingSnapshot(next.latex)];
  for (const key of ["y0", "v0", "dt"] as const) {
    if (change[key] === undefined && current[key] === before[key]) next[key] = after[key];
  }
  return next;
}

/** Parte do estado guardada em `params_json` e `default_params`. */
export type LabParams = Omit<LabSnapshot, "latex">;

export function paramsOf({ values, y0, v0, dt, tMax, view, curves }: LabSnapshot): LabParams {
  return { values, y0, v0, dt, tMax, view, curves };
}

/** Divisão usada pelos gráficos salvos: `params_json` e `view_config_json`. */
export function graphConfigOf({ values, y0, v0, dt, tMax, view, curves }: LabSnapshot) {
  return { params: { values, y0, v0, dt, tMax }, viewConfig: { view, curves } };
}

const VIEWS: readonly unknown[] = ["evolution", "phase", "field"] satisfies View[];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Reconstrói o estado a partir de JSON do servidor, ignorando o que não for válido. */
export function restoreSnapshot(latex: string, params: unknown): LabSnapshot {
  const source = isRecord(params) ? params : {};
  const start = startingSnapshot(latex);
  const curves = isRecord(source["curves"]) ? source["curves"] : {};
  const number = (key: "y0" | "v0" | "dt" | "tMax", valid: (n: number) => boolean) => {
    const value = source[key];
    return isNumber(value) && valid(value) ? value : start[key];
  };
  const curve = (key: Curve) => {
    const value = curves[key];
    return typeof value === "boolean" ? value : start.curves[key];
  };
  const values = isRecord(source["values"]) ? Object.entries(source["values"]) : [];
  return {
    latex,
    values: Object.fromEntries(values.filter((entry): entry is [string, number] => isNumber(entry[1]))),
    y0: number("y0", () => true),
    v0: number("v0", () => true),
    dt: number("dt", (n) => n > 0),
    tMax: number("tMax", (n) => n > 0),
    view: VIEWS.includes(source["view"]) ? (source["view"] as View) : start.view,
    curves: { analytic: curve("analytic"), rk4: curve("rk4"), euler: curve("euler") },
  };
}
