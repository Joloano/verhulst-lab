import type { DiagnosticRow } from "../lab/Diagnostics";
import type { Report } from "../export/report";
import { baseLayout, type Figure } from "../lab/figure";
import { formatNumber } from "../format";
import { COLORS, INSTANTS } from "../theme";
import { EQUATIONS, type FieldSnapshot, instantsOf } from "./snapshot";
import type { FieldResult } from "./useField";

const SAMPLES = 200;

/** A solução em alguns instantes, um sobre o outro: o que um gráfico impresso pode mostrar. */
export function instantsFigure(snapshot: FieldSnapshot, result: FieldResult): Figure {
  const { model, length } = snapshot;
  const { profile, series } = result;
  const x = Array.from({ length: SAMPLES + 1 }, (_, i) => (i * length) / SAMPLES);
  const later = instantsOf(snapshot).map((t, i) => ({
    name: `t = ${formatNumber(t)}`,
    y: x.map((position) => series(position, t)),
    // Sem a simplificação do Plotly, que deixa as curvas suaves com cantos na imagem ampliada.
    line: { color: INSTANTS[i] ?? COLORS.text, width: 2.5, simplify: false },
  }));
  const curves = [
    // No início, vale a própria f(x): a série oscila perto de um degrau.
    {
      name: "t = 0, início",
      y: x.map(profile),
      line: { color: COLORS.muted, width: 1.5, dash: "dash" as const },
    },
    ...later,
  ];
  const values = curves.flatMap(({ y }) => y);
  const high = values.reduce((top, u) => Math.max(top, u), 0);
  const low = values.reduce((bottom, u) => Math.min(bottom, u), 0);
  const margin = (high - low || 1) * 0.08;
  return {
    data: curves.map((curve) => ({ type: "scatter", mode: "lines", x, ...curve })),
    layout: {
      ...baseLayout(
        "x",
        model === "heat" ? "temperatura u(x, t)" : "deslocamento u(x, t)",
        [0, length],
        [low < 0 ? low - margin : low, high + margin],
        `campo:${model}`,
      ),
      hovermode: "x unified",
    },
  };
}

/** O que se sabe do comportamento sem olhar para um instante. */
export const outlook = (
  { model, ends, length, speed }: FieldSnapshot,
  { coefs }: Pick<FieldResult, "coefs">,
): DiagnosticRow =>
  model === "wave"
    ? { label: "Período, 2L/c", value: formatNumber((2 * length) / speed) }
    : {
        label: "Depois de muito tempo",
        value: ends === "fixed" ? "u = 0" : `u = ${formatNumber(coefs[0] ?? 0)}, a média inicial`,
      };

function shapeText({ shape, height, length, peak }: FieldSnapshot, formula: string | null): string {
  const top = formatNumber(height);
  switch (shape) {
    case "constant":
      return `${top} em toda a barra`;
    case "half":
      return `${top} de 0 a ${formatNumber(length / 2)}, e 0 no resto`;
    case "peak":
      return `bico de altura ${top} em x = ${formatNumber(peak * length)}`;
    case "sine":
      return `${top} · sen(πx/L)`;
    case "custom":
      return formula ?? "";
  }
}

/** O estudo pronto para virar PNG, PDF ou gráfico da biblioteca. */
export function fieldReport(
  snapshot: FieldSnapshot,
  result: FieldResult,
  text: Pick<Report, "title" | "statement" | "steps">,
): Report {
  const { model, ends, length, speed, terms } = snapshot;
  const isHeat = model === "heat";
  const middle = length / 2;
  return {
    ...text,
    title: text.title.trim() || (isHeat ? "Calor em uma barra" : "Corda vibrante"),
    latex: EQUATIONS[model],
    parameters: [
      { label: "f(x)", value: shapeText(snapshot, result.formula) },
      ...(isHeat
        ? [{ label: "pontas", value: ends === "fixed" ? "no gelo, u = 0" : "isoladas" }]
        : []),
      { label: isHeat ? "α" : "c", value: formatNumber(speed) },
      { label: "L", value: formatNumber(length) },
      { label: "termos da série", value: String(terms) },
    ],
    diagnostics: [
      ...instantsOf(snapshot).map((t) => ({
        label: `u no meio, t = ${formatNumber(t)}`,
        value: formatNumber(result.series(middle, t)),
      })),
      outlook(snapshot, result),
    ],
    figure: instantsFigure(snapshot, result),
  };
}
