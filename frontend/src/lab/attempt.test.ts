import { describe, expect, it } from "vitest";

import type { ParsedEquation } from "../api/math";
import { evaluateAttempt } from "./attempt";

const ode = (rhs: string): ParsedEquation => ({
  equation_type: "ODE_1ST", dependent_var: "P", independent_var: "t", rhs_expression: rhs,
  analytic_closed_form: null, detected_parameters: [],
});
const solution = (rhs: string): ParsedEquation => ({ ...ode(rhs), equation_type: "EXPLICIT_FN" });
const logistic = ode("r * P * (1 - P / K)");
const inputs = { values: { r: 0.5, K: 100 }, y0: 10, tMax: 20 };
const bounds = { tMin: 0, tMax: 20, yMin: 0, yMax: 120 };
const judge = (written: ParsedEquation, equation = logistic, change = {}) =>
  evaluateAttempt(equation, written, { ...inputs, ...change }, bounds);

describe("solução final", () => {
  it.each([
    "K / (1 + (K - P_0) / P_0 * e^(-r * t))",
    "100 / (1 + 9 * e^(-0.5 * t))",
    "K * P0 * e^(r * t) / (K + P0 * (e^(r * t) - 1))",
  ])("aceita formas equivalentes: %s", (rhs) => {
    const verdict = judge(solution(rhs));
    expect(verdict.status).toBe("correct");
    expect(verdict.curve?.y[0]).toBeCloseTo(10);
  });

  it("separa o erro na constante do erro na integração", () => {
    const constant = judge(solution("100 / (1 + 4 * e^(-0.5 * t))"));
    expect(constant.status).toBe("partial");
    expect(constant.detail).toContain("começa em 20, e deveria começar em 10");
    const integration = judge(solution("100 / (1 + 9 * e^(-r * t / 2))"));
    expect(integration.status).toBe("wrong");
    expect(integration.detail).toMatch(/sua curva varia .* e a equação pede .*O começo está certo/);
  });

  it("não se deixa enganar por curvas que logo se estabilizam", () => {
    const wrong = judge(solution("K / (1 + 9 * e^(-2 * r * t))"), logistic, {
      tMax: 200, values: { r: 3, K: 100 },
    });
    expect(wrong.status).toBe("wrong");
  });

  it("reconhece soluções constantes e recusa as que não são de equilíbrio", () => {
    expect(judge(solution("100"), logistic, { y0: 100 }).status).toBe("correct");
    expect(judge(solution("100")).status).toBe("partial");
    expect(judge(solution("50"), logistic, { y0: 50 }).status).toBe("wrong");
  });

  it("reconhece a solução geral e pede a constante", () => {
    const general = judge(solution("K / (1 + A * e^(-r * t))"));
    expect(general).toMatchObject({ status: "partial", title: "Solução geral correta", curve: null });
    expect(general.detail).toContain("Falta encontrar A usando P(0) = 10");
    expect(judge(solution("K + A * e^(-r * t)")).status).toBe("wrong");
  });

  it("vale também para equações que dependem do tempo", () => {
    const seasonal = ode("cos(t) * P");
    expect(judge(solution("P0 * e^(sin(t))"), seasonal).status).toBe("correct");
    expect(judge(solution("P0 * e^(cos(t))"), seasonal).status).toBe("wrong");
  });

  it("explica quando a função deixa de existir", () => {
    const verdict = judge(solution("10 * sqrt(1 - t)"));
    expect(verdict.status).toBe("wrong");
  });
});

it("compara uma equação reescrita com a do modelo", () => {
  expect(judge(ode("r * P - r * P^2 / K")).status).toBe("correct");
  expect(judge(ode("r * P - P^2 / K")).status).toBe("wrong");
  expect(judge({ ...ode("y"), dependent_var: "y" }).status).toBe("unsupported");
});

describe("segunda ordem", () => {
  const spring: ParsedEquation = {
    ...ode("-4 * x"), equation_type: "ODE_2ND", dependent_var: "x",
  };
  const about = (rhs: string, change = {}) =>
    judge({ ...solution(rhs), dependent_var: "x" }, spring, { values: {}, y0: 1, v0: 0, ...change });

  it("confere a equação e as duas condições iniciais", () => {
    expect(about("cos(2 * t)").status).toBe("correct");
    expect(about("cos(2 * t) + sin(2 * t)")).toMatchObject({
      status: "partial", title: "Satisfaz a equação, mas com outra velocidade inicial",
    });
    expect(about("cos(2 * t) + v0 / 2 * sin(2 * t)", { v0: 3 }).status).toBe("correct");
    expect(about("3 * cos(2 * t)").title).toContain("começa no lugar errado");
    expect(about("cos(t)").detail).toContain("a segunda derivada da sua curva");
  });

  it("reconhece a solução geral com duas constantes", () => {
    const general = about("A * cos(2 * t) + B * sin(2 * t)");
    expect(general.title).toBe("Solução geral correta");
    expect(general.detail).toContain("A, B usando x(0) = 1 e x'(0) = 0");
  });

  it("compara equações reescritas, mas não de ordens diferentes", () => {
    const same = { ...spring, rhs_expression: "-(4 * x)" };
    expect(judge(same, spring).status).toBe("correct");
    expect(judge({ ...spring, rhs_expression: "-4 * x - x_dot" }, spring).status).toBe("wrong");
    expect(judge({ ...ode("x"), dependent_var: "x" }, spring).status).toBe("unsupported");
  });
});
