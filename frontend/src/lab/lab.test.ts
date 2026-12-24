import { describe, expect, it } from "vitest";

import type { ParsedEquation } from "../api/math";
import { diagnosticRows } from "./Diagnostics";
import { buildFigure } from "./figure";
import { type OdeSimulation, simulate } from "./simulation";
import { DEFAULT_SNAPSHOT } from "./snapshot";

const logistic: ParsedEquation = {
  equation_type: "ODE_1ST",
  dependent_var: "P",
  independent_var: "t",
  rhs_expression: "r * P * (1 - P / K)",
  analytic_closed_form: "K / (1 + ((K - P0) / P0) * exp(-r * t))", isolated_latex: null,
  detected_parameters: [],
};
const inputs = { values: { r: 0.5, K: 100 }, y0: 10, dt: 0.1, tMax: 20 };

function run(equation: ParsedEquation, change: Partial<typeof inputs> = {}): OdeSimulation {
  const result = simulate(equation, { ...inputs, ...change });
  if (!result.ok || result.data.kind !== "ode") throw new Error("simulação de EDO esperada");
  return result.data;
}

it("compara os dois métodos com a solução analítica", () => {
  const { errors, gap } = run(logistic);
  expect(errors?.rk4?.max).toBeLessThan(1e-4);
  expect(errors?.euler?.max).toBeGreaterThan(errors?.rk4?.max ?? Infinity);
  expect(gap?.max).toBeCloseTo(errors?.euler?.max ?? 0, 3);
});

describe("a solução exata só aparece enquanto vale", () => {
  const equation = (rhs_expression: string, analytic_closed_form: string) => ({
    ...logistic, dependent_var: "y", rhs_expression, analytic_closed_form,
  });
  const last = ({ analytic }: OdeSimulation) => analytic?.t.at(-1);

  it("em uma população, para qualquer valor inicial, até a curva explodir", () => {
    expect(run(logistic, { y0: 0 }).analytic?.y.every((y) => y === 0)).toBe(true);
    expect(last(run(logistic, { y0: 150 }))).toBeCloseTo(20);
    // Abaixo de zero, vai a -∞ em t = ln(21)/r, e a fórmula reaparece vinda de +∞.
    const sim = run(logistic, { y0: -5 });
    expect(last(sim)).toBeCloseTo(Math.log(21) / 0.5, 1);
    expect(Math.max(...(sim.analytic?.y ?? [NaN]))).toBeLessThan(0);
    expect(sim.errors?.rk4?.max).toBeGreaterThan(0);
  });

  it("com duas raízes, não atravessa a assíntota nem quando volta depressa", () => {
    const reaction = {
      ...logistic, dependent_var: "X", rhs_expression: "k * (a - X) * (b - X)",
      analytic_closed_form:
        "(100 - 60 * ((X0 - 100) / (X0 - 60) * exp(k * 40 * t))) / (1 - ((X0 - 100) / (X0 - 60) * exp(k * 40 * t)))",
    };
    const values = { k: 0.02, a: 100, b: 60 } as never;
    expect(last(run(reaction, { values, y0: 120, tMax: 4 }))).toBeCloseTo(Math.log(3) / 0.8, 1);
    expect(run(reaction, { values, y0: 120, tMax: 4000 }).analytic).toBeNull();
    expect(last(run(reaction, { values, y0: 0, tMax: 4 }))).toBeCloseTo(4);
  });

  it("com módulo, só enquanto a curva não muda de sinal", () => {
    const decay = equation("-abs(y)", "y0 * exp(-t)");
    expect(last(run(decay, { y0: 2 }))).toBeCloseTo(20);
    expect(run(decay, { y0: -2 })).toMatchObject({ analytic: null, errors: null });
    // Parte de 2 e cruza o zero em t = ln 3.
    const falling = equation("-1 - abs(y)", "-1 + (y0 + 1) * exp(-t)");
    expect(last(run(falling, { y0: 2 }))).toBeCloseTo(Math.log(3), 1);
  });

  it("não some com constantes grandes, atrito zero ou valores minúsculos", () => {
    const cooling = equation("-k * (y - A)", "A + (y0 - A) * exp(-k * t)");
    for (const k of [0, 1e-6, 0.5, 40, 500, 1e5]) {
      for (const y0 of [90, 20, 1e-7, -3e6]) {
        const sim = run(cooling, { values: { k, A: 20 } as never, y0 });
        expect([k, y0, last(sim)]).toEqual([k, y0, expect.closeTo(20)]);
      }
    }
    const seasonal = {
      ...logistic, rhs_expression: "r * (1 + a * sin(w * t)) * P * (1 - P / K)",
      analytic_closed_form:
        "K / (1 + ((K - P0) / P0) * exp(-(r*(t + a*(1 - cos(w*t))/w))))",
    };
    // A taxa troca de sinal muitas vezes: a curva vai e volta, sem saltar.
    const values = { r: 3, a: 40, w: 31, K: 100 } as never;
    expect(last(run(seasonal, { values }))).toBeCloseTo(20);
  });
});

describe("quando a população acaba", () => {
  const harvest = {
    ...logistic,
    rhs_expression: "r * P * (1 - P / K) - h",
    analytic_closed_form: null, isolated_latex: null,
  };
  const collapse = (change: Partial<typeof inputs> = {}) =>
    run(harvest, { values: { r: 0.5, K: 100, h: 14 } as never, y0: 30, dt: 0.5, tMax: 40, ...change });

  it("diz quando, pela equação e não pelo passo escolhido", () => {
    // O tempo é a integral de dP/(h - rP(1 - P/K)), de 0 a 30: um arco tangente.
    const root = Math.sqrt(4 * 0.005 * 14 - 0.5 ** 2);
    const exact = (2 / root) * (Math.atan(0.5 / root) - Math.atan(0.2 / root));
    for (const dt of [0.01, 0.5, 2]) expect(collapse({ dt }).extinction).toBeCloseTo(exact, 5);
    expect(diagnosticRows(harvest, collapse())[0]).toEqual({
      label: "P chega a zero", value: "em t = 4,3908; uma população acaba aí",
    });
  });

  it("a queda não esconde o resto do gráfico, e o que vem depois não entra nas contas", () => {
    const sim = collapse();
    expect(sim.rk4.status).toBe("DIVERGED");
    const { yMin, yMax } = sim.bounds;
    expect(-yMin / (yMax - yMin)).toBeLessThan(0.25);
    expect(sim.gap?.max).toBeLessThan(5);
    expect(diagnosticRows(harvest, sim).map(({ label }) => label)).toEqual([
      "P chega a zero", "Equilíbrios", "Inflexão", "Euler vs. RK4",
    ]);
  });

  it("o gráfico marca onde o modelo não vale, com a frase longe da curva", () => {
    const layoutOf = (sim: OdeSimulation, view: "evolution" | "field" | "phase") =>
      buildFigure(harvest, sim, { ...DEFAULT_SNAPSHOT, view }).layout;
    for (const view of ["evolution", "field"] as const) {
      const { shapes, annotations } = layoutOf(collapse(), view);
      expect(shapes).toMatchObject([{ y0: collapse().bounds.yMin, y1: 0 }]);
      expect(annotations).toMatchObject([{ xanchor: "right" }]);
    }
    expect(layoutOf(collapse({ tMax: 5 }), "evolution").annotations?.[0]?.xanchor).toBe("left");
    expect(layoutOf(collapse(), "phase").shapes).toBeUndefined();
    const safe = run(harvest, { values: { r: 0.5, K: 100, h: 8 } as never, y0: 30, tMax: 40 });
    expect(safe.extinction).toBeNull();
    expect(layoutOf(safe, "evolution").shapes).toBeUndefined();
  });

  it("não confunde o erro de um passo grande nem outra grandeza com uma população que acaba", () => {
    const coarse = run(logistic, { values: { r: 3, K: 100 }, y0: 500, dt: 1 });
    expect(Math.min(...coarse.euler.y)).toBeLessThan(0);
    expect(coarse.extinction).toBeNull();
    const cooling = {
      ...logistic, dependent_var: "T", rhs_expression: "-k * (T - A)", analytic_closed_form: null,
    };
    const frozen = run(cooling, { values: { k: 0.5, A: -10 } as never, y0: 90 });
    expect(Math.min(...frozen.rk4.y)).toBeLessThan(0);
    expect(frozen.extinction).toBeNull();
  });
});

it("só atribui a inflexão à solução que passa por ela", () => {
  const inflection = (y0: number) =>
    diagnosticRows(logistic, run(logistic, { y0 })).find((row) => row.label === "Inflexão")?.value;
  expect(inflection(10)).toBe("P = 50, dP/dt = 12,5");
  expect(inflection(60)).toContain("não atingida");
});

it("não traça linha de fase para EDO não autônoma", () => {
  expect(run({ ...logistic, rhs_expression: "r * P * sin(t)" }).phase).toBeNull();
  expect(run({ ...logistic, rhs_expression: "r * P / K" }).phase).not.toBeNull();
});

it("informa passo inválido em vez de lançar", () => {
  expect(simulate(logistic, { ...inputs, dt: 0 })).toMatchObject({ ok: false });
});

it("limita os pontos desenhados e destaca a analítica com tracejado", () => {
  const sim = run(logistic, { dt: 0.001 });
  const { data } = buildFigure(logistic, sim, { ...DEFAULT_SNAPSHOT, view: "evolution" });
  expect(data.map((trace) => trace.name)).toEqual(["Euler", "RK4", "Analítica"]);
  expect((data[1] as { x: number[] }).x.length).toBeLessThanOrEqual(1001);
  expect(data[2]).toMatchObject({ line: { dash: "dash" } });
});

it("rotula os equilíbrios e orienta o fluxo na linha de fase", () => {
  const figure = buildFigure(logistic, run(logistic), { ...DEFAULT_SNAPSHOT, view: "phase" });
  const text = figure.data.flatMap((trace) => (trace as { text?: string[] }).text ?? []);
  expect(text).toEqual(["0 (instável)", "100 (estável)", "inflexão em 50"]);
  expect(figure.data[1]).toMatchObject({
    marker: { symbol: ["triangle-right", "triangle-left"] },
  });
});

it("simula o movimento de segunda ordem e o mostra no plano de fase", () => {
  const spring: ParsedEquation = {
    equation_type: "ODE_2ND", dependent_var: "x", independent_var: "t",
    rhs_expression: "(-b * x_dot - k * x) / m", analytic_closed_form: null, isolated_latex: null, detected_parameters: [],
  };
  const result = simulate(spring, { values: { m: 2, b: 2, k: 50 }, y0: 10, v0: 0, dt: 0.01, tMax: 6 });
  if (!result.ok || result.data.kind !== "motion") throw new Error("movimento esperado");
  const rows = Object.fromEntries(diagnosticRows(spring, result.data).map((r) => [r.label, r.value]));
  expect(rows["Movimento"]).toContain("subamortecido");
  expect(rows["Período"]).toMatch(/^t = 1,26/);
  expect(result.data.errors?.rk4?.max).toBeLessThan(1e-4);
  const figure = buildFigure(spring, result.data, { ...DEFAULT_SNAPSHOT, view: "phase", latex: "l" });
  expect(figure.data.map((trace) => trace.name)).toEqual(["Direções", "Movimento (RK4)", "Sentido", "Início"]);
});
