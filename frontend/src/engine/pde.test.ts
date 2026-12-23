import { describe, expect, it } from "vitest";

import { CELLS, coefficients, finiteDifferences, frameAt, seriesSolution } from "./pde";

const bar = { model: "heat", ends: "fixed", length: 40, speed: 1.14 } as const;
const string = { model: "wave", ends: "fixed", length: 1, speed: 2 } as const;
const pluck = (x: number) => (x < 0.5 ? 2 * x : 2 * (1 - x));

describe("séries de Fourier", () => {
  it("um único seno tem um único coeficiente", () => {
    const coefs = coefficients((x) => 3 * Math.sin((2 * Math.PI * x) / 40), 40, "fixed", 5);
    expect(coefs.map((c) => Math.round(c * 1e6) / 1e6 + 0)).toEqual([0, 3, 0, 0, 0]);
  });

  it("a corda puxada no meio não tem harmônicos pares", () => {
    const coefs = coefficients(pluck, 1, "fixed", 6);
    expect(coefs[0]).toBeCloseTo(8 / Math.PI ** 2, 5);
    expect([coefs[1], coefs[3], coefs[5]].every((c) => Math.abs(c ?? 1) < 1e-9)).toBe(true);
  });

  it("a barra isolada conserva o calor e tende à média", () => {
    const step = (x: number) => (x < 20 ? 100 : 0);
    const coefs = coefficients(step, 40, "insulated", 50);
    const u = seriesSolution(coefs, { ...bar, ends: "insulated" });
    expect(u(3, 1e5)).toBeCloseTo(50, 0);
    const { frames } = finiteDifferences(step, { ...bar, ends: "insulated" }, 0.4, 600);
    const heat = (row: Float64Array) =>
      row.reduce((sum, value, i) => sum + value * (i === 0 || i === CELLS ? 0.5 : 1), 0);
    const [first, last] = [frames[0], frames.at(-1)] as [Float64Array, Float64Array];
    expect(heat(last)).toBeCloseTo(heat(first), 6);
  });
});

describe("diferenças finitas", () => {
  it.each([
    ["calor", bar, (x: number) => 100 * Math.sin((Math.PI * x) / 40), 0.4, 130],
    ["corda", string, pluck, 1, 0.73],
  ] as const)("%s: concorda com a série", (_, medium, f, ratio, t) => {
    const u = seriesSolution(coefficients(f, medium.length, "fixed", 50), medium);
    const grid = finiteDifferences(f, medium, ratio, 2 * t);
    const scale = Math.max(...Array.from({ length: 41 }, (__, i) => f((i * medium.length) / 40)));
    const row = frameAt(grid, t);
    const time = Math.round(t / grid.dt) * grid.dt;
    row.forEach((value, i) => {
      const exact = u((i * medium.length) / CELLS, time);
      expect(Math.abs(value - exact) / scale).toBeLessThan(0.02);
    });
  });

  it("explode ao passar do limite de estabilidade", () => {
    const step = (x: number) => (x > 10 && x < 30 ? 100 : 0);
    expect(finiteDifferences(step, bar, 0.5, 300).unstable).toBe(false);
    expect(finiteDifferences(step, bar, 0.55, 300).unstable).toBe(true);
    expect(finiteDifferences(pluck, string, 1.05, 5).unstable).toBe(true);
  });

  it("a corda volta à forma inicial depois de um período, 2L/c", () => {
    const grid = finiteDifferences(pluck, string, 1, 2);
    frameAt(grid, 1).forEach((value, i) => expect(value).toBeCloseTo(pluck(i / CELLS), 6));
  });
});
