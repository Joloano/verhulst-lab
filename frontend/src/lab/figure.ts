import type { Data, Layout } from "plotly.js-basic-dist-min";

import type { ParsedEquation } from "../api/math";
import type { Trajectory } from "../engine/integrators";
import type { Equilibrium } from "../engine/phase";
import { formatNumber } from "../format";
import { COLORS, FONT_SANS } from "../theme";
import type { MotionSimulation, OdeSimulation, Simulation } from "./simulation";
import type { LabSnapshot } from "./snapshot";

export interface Figure {
  data: Data[];
  layout: Partial<Layout>;
}

/** Acima disto, pontos extras não mudam o traço e só atrasam os sliders. */
const MAX_DRAWN_POINTS = 1000;
/** Até aqui os passos de Euler aparecem como marcadores, para tornar o `dt` visível. */
const MAX_STEP_MARKERS = 60;

function thin({ t, y }: Pick<Trajectory, "t" | "y">): { x: number[]; y: number[] } {
  const stride = Math.ceil(t.length / MAX_DRAWN_POINTS);
  if (stride <= 1) return { x: t, y };
  const keep = (_: number, i: number) => i % stride === 0 || i === t.length - 1;
  return { x: t.filter(keep), y: y.filter(keep) };
}

export function baseLayout(
  xTitle: string,
  yTitle: string,
  xRange: [number, number],
  yRange: [number, number],
  revision: string,
): Partial<Layout> {
  const axis = {
    gridcolor: COLORS.surfaceMuted,
    linecolor: COLORS.border,
    zerolinecolor: COLORS.muted,
    zerolinewidth: 1,
    showline: true,
    ticks: "outside" as const,
    tickcolor: COLORS.border,
  };
  return {
    paper_bgcolor: COLORS.surface,
    plot_bgcolor: COLORS.surface,
    font: { family: FONT_SANS, size: 12, color: COLORS.text },
    margin: { l: 60, r: 20, t: 36, b: 48 },
    separators: ",.",
    legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom" },
    hoverlabel: { bgcolor: COLORS.surface, bordercolor: COLORS.border },
    xaxis: { ...axis, title: { text: xTitle }, range: xRange },
    yaxis: { ...axis, title: { text: yTitle }, range: yRange },
    // Mantém o zoom da pessoa enquanto ela move os sliders.
    uirevision: revision,
  };
}

/** Larga e por baixo das demais: quando está certa, aparece como um contorno da curva exata. */
export function withAttempt(figure: Figure, curve: Trajectory): Figure {
  const line = { color: COLORS.attempt, width: 7 };
  const trace: Data = { type: "scatter", mode: "lines", name: "Sua solução", ...thin(curve), line };
  return { ...figure, data: [trace, ...figure.data] };
}

function evolution(sim: Simulation, curves: LabSnapshot["curves"]): Data[] {
  if (sim.kind === "explicit") {
    const line = { color: COLORS.rk4, width: 2.5 };
    return [{ type: "scatter", mode: "lines", name: "Função", ...thin(sim.curve), line }];
  }
  const data: Data[] = [];
  if (curves.euler) {
    data.push({
      type: "scatter",
      mode: sim.euler.t.length <= MAX_STEP_MARKERS ? "lines+markers" : "lines",
      name: "Euler",
      ...thin(sim.euler),
      line: { color: COLORS.euler, width: 1.5 },
      marker: { color: COLORS.euler, size: 5 },
    });
  }
  if (curves.rk4) {
    const line = { color: COLORS.rk4, width: 2.5 };
    data.push({ type: "scatter", mode: "lines", name: "RK4", ...thin(sim.rk4), line });
  }
  if (curves.analytic && sim.analytic) {
    const line = { color: COLORS.analytic, width: 1.5, dash: "dash" as const };
    data.push({ type: "scatter", mode: "lines", name: "Analítica", ...thin(sim.analytic), line });
  }
  return data;
}

export const STABILITY = {
  STABLE: { label: "estável", color: COLORS.stable, symbol: "circle" },
  UNSTABLE: { label: "instável", color: COLORS.unstable, symbol: "circle-open" },
  SEMI_STABLE: { label: "semiestável", color: COLORS.euler, symbol: "diamond-open" },
} as const;

/** Setas sobre o eixo: para a direita onde a população cresce. */
function flowArrows(equilibria: Equilibrium[], bounds: Simulation["bounds"], phase: OdeSimulation) {
  const { yMin, yMax } = bounds;
  const edges = [yMin, ...equilibria.map((e) => e.y), yMax];
  const { y: nodes, rate } = phase.phase ?? { y: [], rate: [] };
  const x: number[] = [];
  const symbol: ("triangle-right" | "triangle-left")[] = [];
  edges.slice(1).forEach((edge, i) => {
    const start = edges[i] ?? edge;
    if (edge - start < (yMax - yMin) * 0.05) return;
    const middle = (start + edge) / 2;
    const value = rate[nodes.findIndex((node) => node >= middle)] ?? 0;
    if (!Number.isFinite(value) || value === 0) return;
    x.push(middle);
    symbol.push(value > 0 ? "triangle-right" : "triangle-left");
  });
  return { x, symbol };
}

function phaseLine(sim: OdeSimulation): Data[] {
  if (!sim.phase) return [];
  const { y, rate, equilibria, inflections } = sim.phase;
  const arrows = flowArrows(equilibria, sim.bounds, sim);
  return [
    {
      type: "scatter",
      mode: "lines",
      name: "Taxa",
      x: y,
      y: rate,
      line: { color: COLORS.rk4, width: 2.5 },
    },
    {
      type: "scatter",
      mode: "markers",
      name: "Fluxo",
      x: arrows.x,
      y: arrows.x.map(() => 0),
      marker: { symbol: arrows.symbol, size: 13, color: COLORS.muted },
      hoverinfo: "skip",
    },
    ...equilibria.map((point): Data => {
      const { label, color, symbol } = STABILITY[point.stability];
      return {
        type: "scatter",
        mode: "text+markers",
        name: `Equilíbrio ${label}`,
        x: [point.y],
        y: [0],
        text: [`${formatNumber(point.y)} (${label})`],
        // Lado que a curva não ocupa: ela desce em equilíbrios estáveis e sobe nos instáveis.
        textposition: point.stability === "STABLE" ? "bottom left" : "bottom right",
        textfont: { color: COLORS.text },
        marker: { symbol, size: 11, color, line: { color, width: 2 } },
      };
    }),
    {
      type: "scatter",
      mode: "text+markers",
      name: "Inflexão",
      x: inflections.map((p) => p.y),
      y: inflections.map((p) => p.rate),
      marker: { symbol: "x-thin", size: 10, line: { color: COLORS.text, width: 2 } },
      text: inflections.map((p) => `inflexão em ${formatNumber(p.y)}`),
      textposition: "top center",
    },
  ];
}

function segmentsTrace(field: OdeSimulation["field"]): Data {
  const x: (number | null)[] = [];
  const y: (number | null)[] = [];
  for (const s of field) {
    x.push(s.t - s.dt, s.t + s.dt, null);
    y.push(s.y - s.dy, s.y + s.dy, null);
  }
  return {
    type: "scatter",
    mode: "lines",
    name: "Direções",
    x,
    y,
    line: { color: COLORS.muted, width: 1.2 },
    hoverinfo: "skip",
  };
}

/** Posição na horizontal e velocidade na vertical: a órbita mostra o tipo de movimento. */
function phasePlane(sim: MotionSimulation): Data[] {
  const { y, v } = sim.rk4;
  const orbit = thin({ t: y, y: v });
  return [
    ...(sim.flow.length > 0 ? [segmentsTrace(sim.flow)] : []),
    {
      type: "scatter",
      mode: "lines",
      name: "Movimento (RK4)",
      ...orbit,
      line: { color: COLORS.rk4, width: 2.5 },
    },
    {
      type: "scatter",
      mode: "text+markers",
      name: "Início",
      x: y.slice(0, 1),
      y: v.slice(0, 1),
      text: ["início"],
      textposition: "top right",
      textfont: { color: COLORS.text },
      marker: { symbol: "circle", size: 10, color: COLORS.rk4 },
    },
  ];
}

function directions(sim: OdeSimulation): Data[] {
  return [
    segmentsTrace(sim.field),
    {
      type: "scatter",
      mode: "lines",
      name: "Solução (RK4)",
      ...thin(sim.rk4),
      line: { color: COLORS.rk4, width: 2.5 },
    },
  ];
}

export function buildFigure(
  equation: ParsedEquation,
  sim: Simulation,
  { view, curves, latex }: Pick<LabSnapshot, "view" | "curves" | "latex">,
): Figure {
  const { dependent_var: y, independent_var: t } = equation;
  const { tMin, tMax, yMin, yMax } = sim.bounds;
  const revision = `${view}:${latex}`;
  if (sim.kind === "motion" && view !== "evolution") {
    const layout = baseLayout(y, `d${y}/d${t}`, [yMin, yMax], sim.speeds, revision);
    return { data: phasePlane(sim), layout: { ...layout, showlegend: false } };
  }
  if (sim.kind === "ode" && view === "phase" && sim.phase) {
    const finite = sim.phase.rate.filter(Number.isFinite);
    const low = Math.min(0, ...finite);
    const high = Math.max(0, ...finite);
    const margin = (high - low || 1) * 0.12;
    const range: [number, number] = [low - margin, high + margin];
    const pad = (yMax - yMin) * 0.03;
    const domain: [number, number] = [yMin - pad, yMax + pad];
    const layout = baseLayout(y, `d${y}/d${t}`, domain, range, revision);
    // Os pontos já são rotulados no próprio gráfico.
    return { data: phaseLine(sim), layout: { ...layout, showlegend: false } };
  }
  return {
    data: sim.kind === "ode" && view === "field" ? directions(sim) : evolution(sim, curves),
    layout: {
      ...baseLayout(t, `${y}(${t})`, [tMin, tMax], [yMin, yMax], revision),
      // Uma leitura só compara as curvas no mesmo instante.
      hovermode: "x unified",
    },
  };
}
