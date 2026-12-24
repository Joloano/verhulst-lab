import { describe, expect, it } from "vitest";

import type { StepTerm } from "../api/math";
import { agreementOf, equalityOf, solveConstant, stepsIn } from "./relation";

const names = { independent: "t", dependent: "y", rate: "y_dot" };
const bounds = { tMin: 0, tMax: 10, yMin: 0, yMax: 10 };
const term = (kind: StepTerm["kind"], expression: string, variable: string | null = null) =>
  ({ kind, expression, variable }) satisfies StepTerm;
const measure = (...left: StepTerm[]) =>
  equalityOf(left, [term("value", "0")], names, stepsIn(bounds)).bind({ k: 2 });
const point = { t: 1, y: 3, v: 5, dy: 5, dv: 7 };

describe("variação de um lado ao longo de uma solução", () => {
  it.each([
    ["um valor varia com t e com y", term("value", "k * t + y^2"), 2 + 2 * 3 * 5],
    ["e com y', em segunda ordem", term("value", "y_dot^2 / 2"), 5 * 7],
    ["a integral em t dá o que está dentro", term("integral", "k * y", "t"), 6],
    ["a integral em y, vezes y'", term("integral", "k * y", "y"), 6 * 5],
    ["um diferencial, como a integral", term("differential", "1 / y", "y"), 5 / 3],
    ["d/dt já é a variação", term("derivative", "y * t", "t"), 5 + 3],
    ["d/dy só olha para y", term("derivative", "y^2 * t", "y"), 6],
    [
      "a integral na outra grandeza, vezes a taxa dela",
      term("integral", "k * y_dot", "y_dot"),
      10 * 7,
    ],
    ["e a derivada só olha para ela", term("derivative", "y_dot^2 * y", "y_dot"), 2 * 5 * 3],
  ])("%s", (_, side, expected) => {
    expect(measure(side).change(point).left).toBeCloseTo(expected, 6);
  });

  it("uma constante somada não varia, e o tamanho mostra o que se cancelou", () => {
    const { left, size } = measure(term("value", "y - 5 * t + 4")).change(point);
    expect(left).toBeCloseTo(0, 6);
    expect(size).toBeCloseTo(10, 5);
  });
});

describe("concordância", () => {
  const gap = (left: number, right: number, noise = 0) => ({
    left,
    right,
    noise,
    size: Math.abs(left) + Math.abs(right),
  });
  const many = (count: number, one: ReturnType<typeof gap>) =>
    Array.from({ length: count }, () => one);

  it("ignora os pontos em que só há arredondamento", () => {
    const wrong = many(4, gap(1, 2));
    expect(agreementOf([...many(96, gap(1e-12, 0, 1e-9)), ...wrong], 1e-4)).toBe(false);
    expect(agreementOf([...many(96, gap(1, 1)), ...wrong], 1e-4)).toBe(true);
    expect(agreementOf(many(10, gap(1e-12, 0, 1e-9)), 1e-4)).toBeNull();
    expect(agreementOf(many(10, gap(NaN, 1)), 1e-4)).toBeNull();
  });
});

describe("constante que iguala os dois lados", () => {
  it.each([
    ["multiplica", (c: number) => 6 - 2 * c, 3],
    ["está no expoente", (c: number) => Math.exp(c) - 5, Math.log(5)],
    ["é muito pequena", (c: number) => c ** 3 - 1e-9, 1e-3],
  ])("quando ela %s", (_, side, expected) => {
    expect(solveConstant(side)).toBeCloseTo(expected, 6);
  });

  it("não confunde um polo com uma raiz", () => {
    expect(solveConstant((c) => 1 / c)).toBeNaN();
    expect(solveConstant((c) => 1 + c * c)).toBeNaN();
  });
});
