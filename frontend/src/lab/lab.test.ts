import { expect, it } from "vitest";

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
  analytic_closed_form: "K / (1 + ((K - P0) / P0) * exp(-r * t))",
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

it("ignora a solução analítica fora do domínio dela", () => {
  expect(run(logistic, { y0: 0 }).analytic).toBeNull();
  expect(run(logistic, { y0: -5 }).errors).toBeNull();
});

it("mantém a escala legível quando a colheita causa colapso", () => {
  const harvest = {
    ...logistic,
    rhs_expression: "r * P * (1 - P / K) - h",
    analytic_closed_form: null,
  };
  const sim = run(harvest, { values: { r: 0.5, K: 100, h: 20 } as never, y0: 30, tMax: 60 });
  expect(sim.rk4.status).toBe("DIVERGED");
  expect(sim.bounds.yMin).toBeGreaterThan(-400);
  const labels = diagnosticRows(harvest, sim).map((row) => row.label);
  expect(labels).toContain("RK4 divergiu");
  expect(labels).toContain("Euler vs. RK4");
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
