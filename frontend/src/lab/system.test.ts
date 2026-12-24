import { describe, expect, it } from "vitest";

import type { ParsedEquation } from "../api/math";
import { buildReport } from "../export/report";
import { diagnosticRows } from "./Diagnostics";
import { buildFigure } from "./figure";
import { presetGroup, PRESETS } from "./presets";
import { simulate, type SystemSimulation } from "./simulation";
import {
  changed,
  DEFAULT_SNAPSHOT,
  type LabSnapshot,
  restoreSnapshot,
  startingSnapshot,
} from "./snapshot";
import { isSystem, joinSystem, placeReading, splitSystem } from "./system";
import type { Laboratory } from "./useLaboratory";

const raw = String.raw;

describe("texto de um sistema", () => {
  it.each([
    ["x'=y", "y'=-x"],
    [raw`\frac{dx}{dt}=ax`, ""],
    ["", "y'=x"],
  ])("separa e junta %s e %s", (first, second) => {
    const latex = joinSystem({ first, second });
    expect(isSystem(latex)).toBe(true);
    expect(splitSystem(latex)).toEqual({ first, second });
  });

  it("põe o que foi escrito à mão no campo vazio, sem apagar a outra equação", () => {
    const place = (first: string, second: string | null) =>
      splitSystem(placeReading(joinSystem({ first, second }), "y'=-x"));
    expect(place("x'=y", "")).toEqual({ first: "x'=y", second: "y'=-x" });
    expect(place("x'=y", raw`\frac{dy}{dt}=`)).toEqual({ first: "x'=y", second: "y'=-x" });
    expect(place("", "x'=y")).toEqual({ first: "y'=-x", second: "x'=y" });
    // Sem campo vazio, é outra equação.
    expect(place("x'=y", "y'=2x")).toEqual({ first: "y'=-x", second: null });
    expect(place("P'=rP", null)).toEqual({ first: "y'=-x", second: null });
    const whole = joinSystem({ first: "u'=v", second: "v'=-u" });
    expect(placeReading(joinSystem({ first: "x'=y", second: "" }), whole)).toBe(whole);
  });

  it("deixa uma equação sozinha como está, e mostra uma linha a mais", () => {
    expect(splitSystem("x'=y")).toEqual({ first: "x'=y", second: null });
    expect(joinSystem({ first: "x'=y", second: null })).toBe("x'=y");
    expect(splitSystem(raw` \begin{cases} a \\[4pt] b \\ c \end{cases} `)).toEqual({
      first: "a",
      second: raw`b \\ c`,
    });
  });
});

describe("valores de partida", () => {
  const system = joinSystem({ first: "x'=y", second: "y'=-x" });

  it("acompanham a troca entre uma equação e um sistema, salvo os que a pessoa escolheu", () => {
    const single = startingSnapshot("x'=y");
    expect(single).toMatchObject({ y0: 10, v0: 0, dt: 0.5 });
    const both = changed(single, { latex: system });
    expect(both).toMatchObject({ y0: 2, v0: 1, dt: 0.05 });
    expect(changed(both, { latex: "x''=-x" })).toMatchObject({ y0: 10, v0: 0, dt: 0.5 });
    const chosen = changed(changed(both, { v0: 7 }), { latex: "x''=-x" });
    expect(chosen).toMatchObject({ y0: 10, v0: 7 });
    expect(changed(single, { latex: system, y0: 40, v0: 0 })).toMatchObject({
      y0: 40,
      v0: 0,
      dt: 0.05,
    });
    expect(
      changed(both, { latex: joinSystem({ first: "x'=2y", second: "y'=-x" }), y0: 3 }),
    ).toMatchObject({ y0: 3, v0: 1 });
  });

  it("completam um exercício guardado sem eles, sem mudar um zero escolhido", () => {
    expect(restoreSnapshot(system, {})).toMatchObject({ y0: 2, v0: 1 });
    expect(restoreSnapshot(system, { v0: 0 })).toMatchObject({ y0: 2, v0: 0 });
    expect(restoreSnapshot("x''=-x", {})).toMatchObject({ y0: 10, v0: 0 });
  });
});

function modelOf(id: string) {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset || presetGroup(preset) !== "system") throw new Error("não é um sistema");
  const names = [...preset.latex.matchAll(/\\frac\{d(\w)\}|(\w)'/g)].map(([, a, b]) => a ?? b);
  const [rhs_expression = "", second = ""] = preset.rhs.split("; ");
  const equation: ParsedEquation = {
    equation_type: "SYSTEM",
    dependent_var: names[0] ?? "",
    independent_var: "t",
    rhs_expression,
    analytic_closed_form: null,
    isolated_latex: null,
    detected_parameters: [],
    second: { dependent_var: names[1] ?? "", rhs_expression: second },
  };
  const snapshot: LabSnapshot = { ...DEFAULT_SNAPSHOT, ...preset.overrides, latex: preset.latex };
  return { equation, snapshot };
}
function run(id: string, change: Partial<LabSnapshot> = {}) {
  const { equation, snapshot } = modelOf(id);
  const inputs = { ...snapshot, ...change };
  const result = simulate(equation, inputs);
  if (!result.ok || result.data.kind !== "system") throw new Error("simulação falhou");
  const sim: SystemSimulation = result.data;
  return { equation, inputs, sim, rows: diagnosticRows(equation, sim) };
}

describe("predador e presa", () => {
  it("oscila em torno do equilíbrio, sem mudar a relação entre as populações", () => {
    const { sim, rows, inputs } = run("predator", { dt: 0.01 });
    const { a = 0, b = 0, c = 0, k = 0 } = inputs.values;
    const kept = sim.rk4.y.map((x, i) => {
      const y = sim.rk4.v[i] ?? NaN;
      return a * Math.log(y) - b * y + c * Math.log(x) - k * x;
    });
    expect(Math.max(...kept) - Math.min(...kept)).toBeLessThan(1e-6);
    expect(rows[0]).toEqual({
      label: "Equilíbrios no gráfico",
      value: "(x, y) = (0; 0), sela; (x, y) = (30; 20), centro",
    });
    expect(rows[1]?.value).toMatch(/^x: 12,2\d+ a 59,7\d+; y: 9,3\d+ a 36,6\d+$/);
    expect(rows.map(({ label }) => label)).toContain("Euler vs. RK4, y");
  });

  it("mostra as duas curvas no tempo e a órbita no plano de fase", () => {
    const { equation, inputs, sim } = run("predator");
    const names = (view: LabSnapshot["view"], euler = true) =>
      buildFigure(equation, sim, {
        ...inputs,
        view,
        curves: { analytic: true, rk4: true, euler },
      }).data.map(({ name }) => name);
    expect(names("evolution")).toEqual(["x, por Euler", "x", "y, por Euler", "y"]);
    expect(names("evolution", false)).toEqual(["x", "y"]);
    expect(names("phase")).toEqual([
      "Direções",
      "(x, y)",
      "Sentido",
      "Equilíbrio: sela",
      "Equilíbrio: centro",
      "Início",
    ]);
    const { layout } = buildFigure(equation, sim, { ...inputs, view: "phase" });
    expect(layout.xaxis?.range?.[0]).toBe(0);
    // Só "I", girado no eixo, seria um traço.
    expect([layout.xaxis?.title, layout.yaxis?.title]).toEqual([
      { text: "x(t)" },
      { text: "y(t)" },
    ]);
    expect(layout.annotations?.map(({ text }) => text)).toEqual(["sela", "centro", "início"]);
    // As setas dizem para onde se anda: à direita do centro, os predadores aumentam.
    const arrow = sim.flow.find((s) => Math.abs(s.t - 45) < 2 && Math.abs(s.y - 20) < 2);
    expect(arrow?.dy).toBeGreaterThan(0);
  });
});

it("o relatório leva o valor inicial das duas funções", () => {
  const { equation, inputs, sim } = run("epidemic");
  const figure = buildFigure(equation, sim, inputs);
  const lab = {
    status: "ready",
    equation,
    snapshot: inputs,
    figure,
    result: { ok: true, data: sim },
  };
  const report = buildReport(lab as Laboratory, { title: "Gripe", statement: "", steps: "" });
  expect(report?.parameters.map(({ label, value }) => `${label} = ${value}`)).toEqual([
    "b = 0,001",
    "c = 0,2",
    "S0 = 990",
    "I0 = 10",
    "dt = 0,1",
    "t_max = 40",
  ]);
  expect(report?.diagnostics[0]?.value).toBe("I = 0, com qualquer S");
});

it("na epidemia, qualquer número de suscetíveis é equilíbrio se não há infectados", () => {
  const { rows, equation, inputs, sim } = run("epidemic");
  expect(rows[0]).toEqual({ label: "Equilíbrios no gráfico", value: "I = 0, com qualquer S" });
  const { data } = buildFigure(equation, sim, { ...inputs, view: "phase" });
  expect(data.map(({ name }) => name)).toEqual(["Direções", "(S, I)", "Sentido", "Início"]);
});

describe("sistema linear", () => {
  const linear = (values: Record<string, number>) => {
    const { rows, sim } = run("linear", { values });
    const text = Object.fromEntries(rows.map(({ label, value }) => [label, value]));
    return { sim, rest: text["Equilíbrios no gráfico"], eigenvalues: text["Autovalores"], text };
  };

  it("mostra a origem no centro do plano, com os autovalores", () => {
    const { sim, rest, eigenvalues } = linear({ a: -0.2, b: 1, c: -1, d: -0.2 });
    expect(rest).toBe("(x, y) = (0; 0), foco estável");
    expect(eigenvalues).toBe("-0,2 ± 1i");
    for (const [low, high] of sim.spans) expect(low).toBe(-high);
    expect(linear({ a: 0, b: 2, c: -2, d: 0 }).eigenvalues).toBe("± 2i");
    expect(linear({ a: -1, b: 0, c: 0, d: -1 }).eigenvalues).toBe("-1, duplo");
  });

  it("de uma sela, mostra a origem e não a distância a que a órbita chega", () => {
    const { sim, rest, eigenvalues, text } = linear({ a: 3, b: -2, c: 2, d: -2 });
    expect(rest).toBe("(x, y) = (0; 0), sela");
    expect(eigenvalues).toBe("-1 e 2");
    expect(text).toMatchObject({ "RK4 divergiu": "após t = 10" });
    expect(text).not.toHaveProperty("Alcance");
    expect(Math.max(...sim.spans.flat())).toBeLessThan(12);
    expect(sim.bounds.yMax).toBeLessThan(12);
  });

  it("não confunde com linear um produto das duas funções", () => {
    expect(run("predator").sim.isLinear).toBe(false);
    expect(run("predator").rows.map(({ label }) => label)).not.toContain("Autovalores");
  });
});

it("as setas da órbita vão no sentido do tempo", () => {
  const { equation, inputs, sim } = run("predator");
  const { data } = buildFigure(equation, sim, { ...inputs, view: "phase" });
  const arrows = data.find(({ name }) => name === "Sentido") as { x: number[]; y: number[] };
  expect(arrows.x).toHaveLength(9);
  const angles = [0, 3, 6].map((i) => {
    const [x0 = 0, x1 = 0] = arrows.x.slice(i, i + 2);
    const [y0 = 0, y1 = 0] = arrows.y.slice(i, i + 2);
    // Em torno do centro, a órbita anda no sentido anti-horário.
    return (x0 - 30) * (y1 - 20) - (y0 - 20) * (x1 - 30);
  });
  expect(Math.min(...angles)).toBeGreaterThan(0);
});

it("uma força que liga e desliga entre dois instantes da amostra não passa por constante", () => {
  const load = PRESETS.find((preset) => preset.id === "load");
  if (!load) throw new Error("modelo inexistente");
  const equation: ParsedEquation = {
    equation_type: "ODE_2ND",
    dependent_var: "x",
    independent_var: "t",
    rhs_expression: load.rhs,
    analytic_closed_form: null,
    isolated_latex: null,
    detected_parameters: [],
  };
  const snapshot = { ...DEFAULT_SNAPSHOT, ...load.overrides };
  const values = { ...snapshot.values, a: 1, b: 1.01 };
  const result = simulate(equation, { ...snapshot, values });
  if (!result.ok || result.data.kind !== "motion") throw new Error("simulação falhou");
  expect(result.data).toMatchObject({ analytic: null, linear: null, flow: [] });
  expect(diagnosticRows(equation, result.data).map(({ label }) => label)).not.toContain("Período");
});

it("um sistema que depende do tempo não tem setas nem equilíbrios fixos", () => {
  const { equation, snapshot } = modelOf("predator");
  const forced = { ...equation, rhs_expression: "y + step(t - 7)" };
  const result = simulate(forced, snapshot);
  if (!result.ok || result.data.kind !== "system") throw new Error("simulação falhou");
  expect(result.data.flow).toEqual([]);
  expect(result.data.isLinear).toBe(false);
  expect(diagnosticRows(forced, result.data)[0]?.value).toBe("mudam com o tempo");
});
