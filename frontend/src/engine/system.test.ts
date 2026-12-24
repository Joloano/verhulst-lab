import { describe, expect, it } from "vitest";

import { pairByEuler, pairByRk4, planeEquilibria } from "./system";

const at = (value: number, digits = 6) => expect.closeTo(value, digits) as number;

describe("integração de um par de equações", () => {
  const circle = {
    f: (_t: number, _x: number, y = 0) => y,
    g: (_t: number, x: number) => -x,
    start: [1, 0] as const,
  };

  it("o RK4 acompanha o círculo, e o Euler se afasta dele", () => {
    const problem = { ...circle, dt: 0.01, tMax: 10 };
    const rk4 = pairByRk4(problem);
    expect([rk4.y.at(-1), rk4.v.at(-1)]).toEqual([at(Math.cos(10)), at(-Math.sin(10))]);
    const euler = pairByEuler(problem);
    expect(Math.hypot(euler.y.at(-1) ?? 0, euler.v.at(-1) ?? 0)).toBeGreaterThan(1.04);
  });

  it("usa o tempo de cada etapa e para quando a conta explode", () => {
    const { y, v } = pairByRk4({
      f: (t) => 2 * t,
      g: (t) => 3 * t * t,
      start: [0, 0],
      dt: 0.5,
      tMax: 2,
    });
    expect([y.at(-1), v.at(-1)]).toEqual([at(4), at(8)]);
    const boom = pairByRk4({ f: (_t, x) => x * x, g: () => 0, start: [1, 0], dt: 0.01, tMax: 5 });
    expect(boom.status).toBe("DIVERGED");
    expect(boom.t.at(-1)).toBeLessThan(1.1);
  });

  it("recusa passos impossíveis", () => {
    expect(() => pairByRk4({ ...circle, dt: 0, tMax: 1 })).toThrow("positivos");
    expect(() => pairByRk4({ ...circle, dt: 1e-9, tMax: 1 })).toThrow("iterações");
  });
});

describe("equilíbrios no plano", () => {
  const linear = (a: number, b: number, c: number, d: number) =>
    planeEquilibria(
      (x, y) => a * x + b * y,
      (x, y) => c * x + d * y,
      [-3, 2],
      [-1, 4],
    );

  it.each([
    [
      "nó estável",
      [-1, 0, 0, -2],
      "stable node",
      { middle: at(-1.5), spread: at(0.5), isComplex: false },
    ],
    [
      "nó instável",
      [1, 0, 0, 2],
      "unstable node",
      { middle: at(1.5), spread: at(0.5), isComplex: false },
    ],
    [
      "nó de autovalor duplo",
      [-2, 1, 0, -2],
      "stable node",
      { middle: at(-2), spread: 0, isComplex: false },
    ],
    [
      "foco estável",
      [-0.1, 2, -2, -0.1],
      "stable focus",
      { middle: at(-0.1), spread: at(2), isComplex: true },
    ],
    [
      "foco instável",
      [0.1, 1, -1, 0.1],
      "unstable focus",
      { middle: at(0.1), spread: at(1), isComplex: true },
    ],
    ["sela", [3, -2, 2, -2], "saddle", { middle: at(0.5), spread: at(1.5), isComplex: false }],
    ["centro", [0, 1, -4, 0], "center", { middle: 0, spread: at(2), isComplex: true }],
  ] as const)("reconhece um %s", (_, [a, b, c, d], stability, eigenvalues) => {
    const [found, ...others] = linear(a, b, c, d);
    expect(others).toEqual([]);
    expect(found).toEqual({ x: 0, y: 0, stability, eigenvalues });
  });

  it("acha todos, mesmo na borda, e não repete nenhum", () => {
    const [a, b, c, d] = [0.8, 0.04, 0.6, 0.02];
    const found = planeEquilibria(
      (x, y) => x * (a - b * y),
      (x, y) => y * (d * x - c),
      [0, 60],
      [0, 40],
    );
    expect(found).toMatchObject([
      { x: 0, y: 0, stability: "saddle" },
      { x: at(30), y: at(20), stability: "center" },
    ]);
  });

  it("não inventa um equilíbrio fora do intervalo nem onde não há", () => {
    expect(
      planeEquilibria(
        (x) => x - 9,
        (_x, y) => y,
        [0, 5],
        [-1, 1],
      ),
    ).toEqual([]);
    expect(
      planeEquilibria(
        (x) => x * x + 1,
        (_x, y) => y,
        [-5, 5],
        [-1, 1],
      ),
    ).toEqual([]);
  });

  it("marca como degenerados os de uma reta inteira", () => {
    // Epidemia: sem infectados, nada muda.
    const found = planeEquilibria(
      (s, i) => -0.001 * s * i,
      (s, i) => i * (0.001 * s - 0.2),
      [0, 1000],
      [0, 500],
    );
    expect(found.length).toBeGreaterThan(3);
    expect(found.every(({ y, stability }) => y === 0 && stability === "degenerate")).toBe(true);
  });
});
