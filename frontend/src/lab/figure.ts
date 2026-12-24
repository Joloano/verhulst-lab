import type { Data, Layout } from "plotly.js-basic-dist-min";

import type { ParsedEquation } from "../api/math";
import type { FieldBounds } from "../engine/directionField";
import type { Trajectory } from "../engine/integrators";
import type { Equilibrium } from "../engine/phase";
import { formatNumber } from "../format";
import { COLORS, FONT_SANS } from "../theme";
import type { PairTrajectory, PlaneStability } from "../engine/system";
import type { OdeSimulation, Simulation, SystemSimulation } from "./simulation";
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

/** A parte do gráfico em que uma população seria negativa, com a frase longe da curva. */
function belowZero(
  { yMin, tMin, tMax }: FieldBounds,
  extinction: number,
): Pick<Layout, "shapes" | "annotations"> {
  const isLeft = extinction > (tMin + tMax) / 2;
  const side = isLeft ? "left" : "right";
  return {
    shapes: [
      {
        type: "rect",
        layer: "below",
        xref: "paper",
        x0: 0,
        x1: 1,
        y0: yMin,
        y1: 0,
        fillcolor: COLORS.invalid,
        line: { width: 0 },
      },
    ],
    annotations: [
      {
        x: isLeft ? tMin : tMax,
        y: yMin / 2,
        text: "Abaixo de zero, o modelo<br>não vale para uma população",
        align: side,
        showarrow: false,
        xanchor: side,
        yanchor: "middle",
        xshift: isLeft ? 6 : -6,
        yshift: 0,
        // As setas do campo passam por trás da frase.
        bgcolor: COLORS.invalid,
      },
    ],
  };
}

function evolution(
  sim: Exclude<Simulation, SystemSimulation>,
  curves: LabSnapshot["curves"],
): Data[] {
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

function phaseLine(sim: OdeSimulation, hidesAnswers: boolean): Data[] {
  if (!sim.phase) return [];
  const { y, rate, equilibria, inflections } = sim.phase;
  const arrows = flowArrows(equilibria, sim.bounds, sim);
  const points = hidesAnswers ? [] : equilibria;
  const turns = hidesAnswers ? [] : inflections;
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
    ...points.map((point): Data => {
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
      x: turns.map((p) => p.y),
      y: turns.map((p) => p.rate),
      marker: { symbol: "x-thin", size: 10, line: { color: COLORS.text, width: 2 } },
      text: turns.map((p) => `inflexão em ${formatNumber(p.y)}`),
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

type Range = [number, number];

/** Setas ao longo da órbita: sem elas, não dá para saber em que sentido o tempo passa. */
function headings({ y, v }: PairTrajectory, [xs, ys]: [Range, Range]): Data {
  const lengths = y.map((x, i) =>
    i === 0
      ? 0
      : Math.hypot(
          (x - (y[i - 1] ?? x)) / (xs[1] - xs[0]),
          ((v[i] ?? 0) - (v[i - 1] ?? 0)) / (ys[1] - ys[0]),
        ),
  );
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const x: (number | null)[] = [];
  const heights: (number | null)[] = [];
  // Em uma órbita que se repete, só a primeira volta, que tem cerca de duas vezes o gráfico.
  const marks = [0.2, 0.45, 0.7].map((part) => part * Math.min(total, 2));
  let reached = 0;
  lengths.forEach((length, i) => {
    const next = marks[0];
    reached += length;
    if (next === undefined || reached < next || length === 0) return;
    marks.shift();
    x.push(y[i - 1] ?? null, y[i] ?? null, null);
    heights.push(v[i - 1] ?? null, v[i] ?? null, null);
  });
  return {
    type: "scatter",
    mode: "markers",
    name: "Sentido",
    x,
    y: heights,
    hoverinfo: "skip",
    marker: {
      symbol: "arrow",
      angleref: "previous",
      // A seta aponta do primeiro ponto de cada par para o segundo, o único visível.
      size: x.map((_, i) => (i % 3 === 1 ? 16 : 0)),
      color: COLORS.rk4,
      // Com tamanhos diferentes, o Plotly supõe bolhas, com contorno e transparência.
      line: { width: 0 },
      opacity: 1,
    },
  };
}

interface Mark {
  x: number;
  y: number;
  /** O que se lê ao lado do ponto. */
  label: string;
  /** Se o nome fica à esquerda dele. */
  isLeft: boolean;
  /** O que se lê ao passar por ele. */
  name: string;
  marker: NonNullable<Extract<Data, { type?: "scatter" }>["marker"]>;
}

/** Um plano de fase: a órbita sobre as setas, com os pontos nomeados. */
function planeFigure(
  path: PairTrajectory,
  flow: OdeSimulation["field"],
  name: string,
  others: readonly Mark[],
  layout: Partial<Layout>,
  spans: [Range, Range],
): Figure {
  const [x = NaN, next = NaN] = path.y;
  const start: Mark = {
    x,
    y: path.v[0] ?? NaN,
    label: "início",
    // Do lado oposto ao da órbita, para não a encobrir.
    isLeft: next > x,
    name: "Início",
    marker: { symbol: "circle", size: 10, color: COLORS.rk4 },
  };
  const marks = [...others, start];
  return {
    data: [
      ...(flow.length > 0 ? [segmentsTrace(flow)] : []),
      {
        type: "scatter",
        mode: "lines",
        name,
        ...thin({ t: path.y, y: path.v }),
        line: { color: COLORS.rk4, width: 2.5 },
      },
      headings(path, spans),
      ...marks.map(({ x, y, name: spoken, marker }): Data => ({
        type: "scatter",
        mode: "markers",
        name: spoken,
        x: [x],
        y: [y],
        // Um equilíbrio na origem fica em cima dos eixos.
        cliponaxis: false,
        marker,
      })),
    ],
    layout: {
      ...layout,
      // Os pontos já são rotulados no próprio gráfico.
      showlegend: false,
      annotations: marks.map(({ x, y, label, isLeft }) => ({
        x,
        y,
        text: label,
        showarrow: false,
        xanchor: isLeft ? "right" : "left",
        yanchor: "bottom",
        xshift: isLeft ? -8 : 8,
        yshift: 4,
        // As setas passam por trás do nome.
        bgcolor: COLORS.surface,
        borderpad: 1,
      })),
    },
  };
}

/** As duas funções no tempo. A cor diz qual é a função, e o tracejado, o método. */
function pairEvolution(
  sim: SystemSimulation,
  curves: LabSnapshot["curves"],
  names: string[],
): Data[] {
  const colors = [COLORS.rk4, COLORS.second];
  const trace = (path: SystemSimulation["rk4"], i: number, label: string, line: object): Data => ({
    type: "scatter",
    mode: "lines",
    name: `${names[i] ?? ""}${label}`,
    ...thin({ t: path.t, y: i === 0 ? path.y : path.v }),
    line: { color: colors[i] ?? COLORS.text, ...line },
  });
  return [0, 1].flatMap((i) => [
    ...(curves.euler ? [trace(sim.euler, i, ", por Euler", { width: 1.5, dash: "dot" })] : []),
    ...(curves.rk4 ? [trace(sim.rk4, i, "", { width: 2.5 })] : []),
  ]);
}

export const PLANE_STABILITY = {
  "stable node": { label: "nó estável", symbol: "circle", color: COLORS.stable },
  "stable focus": { label: "foco estável", symbol: "circle", color: COLORS.stable },
  "unstable node": { label: "nó instável", symbol: "circle-open", color: COLORS.unstable },
  "unstable focus": { label: "foco instável", symbol: "circle-open", color: COLORS.unstable },
  saddle: { label: "sela", symbol: "x-thin", color: COLORS.unstable },
  center: { label: "centro", symbol: "circle-dot", color: COLORS.text },
  degenerate: { label: "não isolado", symbol: "diamond-open", color: COLORS.muted },
} as const satisfies Record<PlaneStability, { label: string; symbol: string; color: string }>;

/** Acima disto, os equilíbrios formam uma curva, e marcá-los só encobriria a órbita. */
const MAX_MARKED = 6;

function equilibriumMarks({ equilibria, spans: [[low, high]] }: SystemSimulation): Mark[] {
  if (!equilibria || equilibria.length > MAX_MARKED) return [];
  return equilibria.map(({ x, y, stability }) => {
    const { label, color, symbol } = PLANE_STABILITY[stability];
    const marker = { symbol, size: 11, color, line: { color, width: 2 } };
    const isLeft = x > low + 0.8 * (high - low);
    return { x, y, label, isLeft, name: `Equilíbrio: ${label}`, marker };
  });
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

interface FigureOptions extends Pick<LabSnapshot, "view" | "curves" | "latex"> {
  /** Sem os equilíbrios e a inflexão marcados, para quem ainda os procura. */
  hidesAnswers?: boolean;
}

export function buildFigure(
  equation: ParsedEquation,
  sim: Simulation,
  { view, curves, latex, hidesAnswers = false }: FigureOptions,
): Figure {
  const { dependent_var: y, independent_var: t } = equation;
  const { tMin, tMax, yMin, yMax } = sim.bounds;
  const revision = `${view}:${latex}`;
  if (sim.kind === "system") {
    const names = [y, equation.second?.dependent_var ?? ""];
    if (view === "evolution") {
      const layout = baseLayout(t, names.join(", "), [tMin, tMax], [yMin, yMax], revision);
      return {
        data: pairEvolution(sim, curves, names),
        layout: { ...layout, hovermode: "x unified" },
      };
    }
    // Um I sozinho, girado no eixo, vira um traço: I(t) continua legível.
    const [across = "", up = ""] = names.map((name) => `${name}(${t})`);
    const layout = baseLayout(across, up, ...sim.spans, revision);
    const name = `(${names.join(", ")})`;
    const marks = hidesAnswers ? [] : equilibriumMarks(sim);
    return planeFigure(sim.rk4, sim.flow, name, marks, layout, sim.spans);
  }
  if (sim.kind === "motion" && view !== "evolution") {
    const layout = baseLayout(y, `d${y}/d${t}`, [yMin, yMax], sim.speeds, revision);
    const spans: [Range, Range] = [[yMin, yMax], sim.speeds];
    return planeFigure(sim.rk4, sim.flow, "Movimento (RK4)", [], layout, spans);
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
    return { data: phaseLine(sim, hidesAnswers), layout: { ...layout, showlegend: false } };
  }
  return {
    data: sim.kind === "ode" && view === "field" ? directions(sim) : evolution(sim, curves),
    layout: {
      ...baseLayout(t, `${y}(${t})`, [tMin, tMax], [yMin, yMax], revision),
      // Uma leitura só compara as curvas no mesmo instante.
      hovermode: "x unified",
      ...(sim.kind === "ode" && sim.extinction !== null
        ? belowZero(sim.bounds, sim.extinction)
        : {}),
    },
  };
}
