export type View = "evolution" | "phase" | "field";
export type Curve = "analytic" | "rk4" | "euler";

/** Estado serializável de um gráfico: basta para reabri-lo. */
export interface LabSnapshot {
  latex: string;
  values: Record<string, number>;
  y0: number;
  /** Velocidade inicial, só nas equações de segunda ordem. */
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
  const curves = isRecord(source["curves"]) ? source["curves"] : {};
  const number = (key: "y0" | "v0" | "dt" | "tMax", valid: (n: number) => boolean) => {
    const value = source[key];
    return isNumber(value) && valid(value) ? value : DEFAULT_SNAPSHOT[key];
  };
  const curve = (key: Curve) => {
    const value = curves[key];
    return typeof value === "boolean" ? value : DEFAULT_SNAPSHOT.curves[key];
  };
  const values = isRecord(source["values"]) ? Object.entries(source["values"]) : [];
  return {
    latex,
    values: Object.fromEntries(values.filter((entry): entry is [string, number] => isNumber(entry[1]))),
    y0: number("y0", () => true),
    v0: number("v0", () => true),
    dt: number("dt", (n) => n > 0),
    tMax: number("tMax", (n) => n > 0),
    view: VIEWS.includes(source["view"]) ? (source["view"] as View) : DEFAULT_SNAPSHOT.view,
    curves: { analytic: curve("analytic"), rk4: curve("rk4"), euler: curve("euler") },
  };
}
