import { describe, expect, it } from "vitest";

import type { ParsedEquality } from "../api/math";
import { coefficients, type Ends } from "../engine/pde";
import { type FieldSnapshot, HEAT } from "../field/snapshot";
import { shapeOf } from "../field/useField";
import { checkCoefficients } from "./fourier";

const values = { A: 100, L: 20 };
const written = (...formulas: string[]): ParsedEquality[] =>
  formulas.map((formula, i) => ({
    equation: null,
    relation: {
      left: [
        { kind: "value", expression: i === 0 ? "b_n" : (formulas[i - 1] ?? ""), variable: null },
      ],
      right: [{ kind: "value", expression: formula, variable: null }],
    },
  }));
const check = (f: (x: number) => number, ends: Ends, ...formulas: string[]) =>
  checkCoefficients(written(...formulas), {
    coefs: coefficients(f, 20, ends, 50),
    first: ends === "fixed" ? 1 : 0,
    values,
  });

const shape = (name: FieldSnapshot["shape"]) =>
  shapeOf({ ...HEAT, shape: name, height: 100, length: 20, peak: 0.5 }) as (x: number) => number;
const [constant, half, triangle] = [shape("constant"), shape("half"), shape("peak")];

describe("coeficientes de Fourier", () => {
  it.each([
    ["constante", constant, "2 * A / (n * pi) * (1 - (-1)^n)"],
    ["constante, com cosseno", constant, "2 * A * (1 - cos(n * pi)) / (n * pi)"],
    ["meia barra", half, "2 * A / (n * pi) * (1 - cos(n * pi / 2))"],
    ["triângulo", triangle, "8 * A / (n * pi)^2 * sin(n * pi / 2)"],
  ])("aceita a fórmula certa: %s", (_, f, formula) => {
    expect(check(f, "fixed", formula)).toMatchObject({
      status: "correct",
      title: "Coeficientes corretos",
    });
  });

  it("mostra o primeiro harmônico em que a fórmula erra", () => {
    // Vale só para n ímpar.
    const odd = check(constant, "fixed", "4 * A / (n * pi)");
    expect(odd.status).toBe("wrong");
    expect(odd.detail).toBe("Para n = 2, a sua fórmula dá 63,662, e a integral de f(x) dá 0.");
    expect(check(triangle, "fixed", "8 * A / (n * pi)^2 * cos(n * pi / 2)").detail).toMatch(
      /^Para n = 1/,
    );
  });

  it("na barra isolada, deixa n = 0 para a média", () => {
    const verdict = check(half, "insulated", "2 * A / (n * pi) * sin(n * pi / 2)");
    expect(verdict.status).toBe("correct");
    expect(verdict.detail).toContain("O de n = 0 é a média de f(x): 50.");
  });

  it("confere cada forma de uma cadeia", () => {
    const [cosine, power] = [
      "2 * A * (1 - cos(n * pi)) / (n * pi)",
      "2 * A * (1 - (-1)^n) / (n * pi)",
    ];
    expect(check(constant, "fixed", cosine, power).status).toBe("correct");
    expect(check(constant, "fixed", cosine, "2 * A * (1 + (-1)^n) / (n * pi)").title).toBe(
      "Os coeficientes não conferem na 2ª igualdade",
    );
  });

  it("explica o que não dá para conferir", () => {
    expect(check(constant, "fixed", "2 * h / n")).toMatchObject({
      status: "unsupported",
      detail: expect.stringContaining("Parâmetro sem valor: h") as string,
    });
    expect(
      checkCoefficients([{ equation: null, relation: null }], { coefs: [1], first: 1, values })
        .status,
    ).toBe("unsupported");
  });
});
