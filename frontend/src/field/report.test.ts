import { describe, expect, it } from "vitest";

import { coefficients, seriesSolution } from "../engine/pde";
import { INSTANTS } from "../theme";
import { fieldReport, instantsFigure } from "./report";
import { type FieldSnapshot, HEAT, instantsOf, restoreField, WAVE } from "./snapshot";
import { type FieldResult, shapeOf } from "./useField";

function solve(snapshot: FieldSnapshot, formula: string | null = null): FieldResult {
  const profile = shapeOf(snapshot) ?? ((x: number) => x * (snapshot.length - x));
  const coefs = coefficients(profile, snapshot.length, snapshot.ends, 50);
  const series = seriesSolution(coefs.slice(0, snapshot.terms), snapshot);
  return { profile, formula, coefs, series, grid: null, gridError: null };
}
const text = { title: "", statement: "", steps: "" };
const namesOf = (snapshot: FieldSnapshot) =>
  instantsFigure(snapshot, solve(snapshot)).data.map(({ name }) => name);
const rows = (list: { label: string; value: string }[]) =>
  list.map(({ label, value }) => `${label}: ${value}`);

describe("instantes da figura", () => {
  it("no calor, olha mais para o começo; na corda, para meia volta", () => {
    expect(instantsOf(HEAT)).toEqual([25, 100, 400]);
    // Meio período é L/c = 2,27: a corda passa pelo zero e chega à forma oposta.
    expect(instantsOf(WAVE)).toEqual([0.568, 1.14, 2.27]);
    expect(instantsOf({ ...WAVE, tMax: 1 })).toEqual([0.25, 0.5, 1]);
  });

  it("usa os escolhidos, em ordem e sem repetir", () => {
    expect(instantsOf({ ...HEAT, instants: [60, 5, 60] })).toEqual([5, 60]);
  });

  it("ignora instantes inválidos em um estudo guardado", () => {
    const saved = (instants: unknown) => restoreField({ field: { ...HEAT, instants } })?.instants;
    expect(saved([10, "20", -1, 0, null, 30, 40, 50])).toEqual([10, 30, 40]);
    expect(saved("10")).toEqual([]);
    expect(saved(undefined)).toEqual([]);
  });
});

describe("figura com os instantes sobrepostos", () => {
  it("mostra o início tracejado e os demais do claro ao escuro", () => {
    const { data, layout } = instantsFigure(HEAT, solve(HEAT));
    expect(namesOf(HEAT)).toEqual(["t = 0, início", "t = 25", "t = 100", "t = 400"]);
    const lines = data.map((trace) => (trace as { line: { color: string; dash?: string } }).line);
    expect(lines.map(({ dash }) => dash)).toEqual(["dash", undefined, undefined, undefined]);
    expect(lines.slice(1).map(({ color }) => color)).toEqual([...INSTANTS]);
    // O início é a própria f(x), sem a oscilação da série junto às pontas.
    expect((data[0] as { y: number[] }).y).toEqual(Array(201).fill(100));
    expect(layout.yaxis?.range).toEqual([0, 108]);
  });

  it("a corda aparece dos dois lados, no meio período", () => {
    const { data, layout } = instantsFigure(WAVE, solve(WAVE));
    const middle = data.map((trace) => (trace as { y: number[] }).y[100] ?? NaN);
    [1, 0.5, 0, -1].forEach((expected, i) => expect(middle[i]).toBeCloseTo(expected, 1));
    const [low = 0, high = 0] = (layout.yaxis?.range ?? []) as number[];
    expect(low).toBeLessThan(-1);
    expect(high).toBeGreaterThan(1);
  });
});

describe("relatório do estudo", () => {
  it("diz a equação, os parâmetros e os valores no meio da barra", () => {
    const report = fieldReport(HEAT, solve(HEAT), text);
    expect(report.title).toBe("Calor em uma barra");
    expect(report.latex).toContain("\\partial");
    expect(rows(report.parameters)).toEqual([
      "f(x): 100 em toda a barra",
      "pontas: no gelo, u = 0",
      "α: 1,14",
      "L: 40",
      "termos da série: 20",
    ]);
    expect(rows(report.diagnostics)).toEqual([
      "u no meio, t = 25: 98,386",
      "u no meio, t = 100: 62,949",
      "u no meio, t = 400: 7,6438",
      "Depois de muito tempo: u = 0",
    ]);
  });

  it("mostra a fórmula escrita, a barra isolada e o período da corda", () => {
    const custom = { ...HEAT, shape: "custom", ends: "insulated" } as const;
    const report = fieldReport(custom, solve(custom, "x * (L - x)"), { ...text, title: "Minha" });
    expect(report.title).toBe("Minha");
    expect(rows(report.parameters).slice(0, 2)).toEqual(["f(x): x * (L - x)", "pontas: isoladas"]);
    expect(report.diagnostics.at(-1)?.value).toMatch(/a média inicial$/);
    const wave = fieldReport(WAVE, solve(WAVE), text);
    expect(rows(wave.parameters)).toEqual([
      "f(x): bico de altura 1 em x = 0,325",
      "c: 0,286",
      "L: 0,65",
      "termos da série: 20",
    ]);
    expect(rows(wave.diagnostics).at(-1)).toBe("Período, 2L/c: 4,5455");
  });
});
