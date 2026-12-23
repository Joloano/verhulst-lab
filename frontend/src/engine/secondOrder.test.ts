import { describe, expect, it } from "vitest";

import { motionByEuler, motionByRk4, solveLinear } from "./secondOrder";

const spring = (k: number, b: number) => (_: number, y: number, v = 0) => -k * y - b * v;

describe("sistema massa-mola", () => {
  it("o RK4 acompanha o cosseno, e o Euler ganha energia", () => {
    const problem = { f: spring(4, 0), y0: 1, v0: 0, dt: 0.05, tMax: 10 };
    const exact = (t: number) => Math.cos(2 * t);
    const worst = (y: number[], t: number[]) =>
      Math.max(...y.map((value, i) => Math.abs(value - exact(t[i] ?? 0))));
    const rk4 = motionByRk4(problem);
    const euler = motionByEuler(problem);
    expect(worst(rk4.y, rk4.t)).toBeLessThan(1e-4);
    expect(worst(euler.y, euler.t)).toBeGreaterThan(0.5);
  });

  it.each([
    [4, 0, "undamped"],
    [25, 2, "under"],
    [25, 10, "critical"],
    [25, 26, "over"],
    [-4, 1, "unstable"],
    [25, -1, "unstable"],
  ] as const)("k = %s, b = %s: %s, com solução exata igual à numérica", (k, b, regime) => {
    const f = spring(k, b);
    const linear = solveLinear(f, 1, 0.5);
    expect(linear?.regime).toBe(regime);
    const { t, y } = motionByRk4({ f, y0: 1, v0: 0.5, dt: 0.001, tMax: 3 });
    const scale = Math.max(...y.map(Math.abs));
    y.forEach((value, i) => {
      if (i % 100 === 0) {
        expect(Math.abs(value - (linear?.solution(t[i] ?? 0) ?? NaN)) / scale).toBeLessThan(1e-6);
      }
    });
  });

  it("encontra o equilíbrio deslocado pelo peso e o período", () => {
    const linear = solveLinear((_, y, v = 0) => 9.8 - 4 * y - 0 * v, 0, 0);
    expect(linear?.rest).toBeCloseTo(2.45);
    expect(linear?.period).toBeCloseTo(Math.PI);
  });

  it("não trata como linear o pêndulo nem a força que varia no tempo", () => {
    expect(solveLinear((_, y) => -Math.sin(y), 1, 0)).toBeNull();
    expect(solveLinear((t, y) => -y + Math.cos(t), 1, 0)).toBeNull();
  });
});
