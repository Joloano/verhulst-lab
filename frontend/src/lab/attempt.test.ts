import { describe, expect, it } from "vitest";

import type { ParsedEquation } from "../api/math";
import { evaluateAttempt } from "./attempt";

const ode = (rhs: string): ParsedEquation => ({
  equation_type: "ODE_1ST", dependent_var: "P", independent_var: "t", rhs_expression: rhs,
  analytic_closed_form: null, isolated_latex: null, detected_parameters: [],
});
const solution = (rhs: string): ParsedEquation => ({ ...ode(rhs), equation_type: "EXPLICIT_FN" });
const logistic = ode("r * P * (1 - P / K)");
const inputs = { values: { r: 0.5, K: 100 }, y0: 10, tMax: 20 };
const bounds = { tMin: 0, tMax: 20, yMin: 0, yMax: 120 };
const judge = (written: ParsedEquation, equation = logistic, change = {}) =>
  evaluateAttempt(equation, [{ equation: written, relation: null }], { ...inputs, ...change }, bounds);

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

describe("arredondamento", () => {
  const verdict = (equation: ParsedEquation, rhs: string, values: Record<string, number>, change = {}) =>
    evaluateAttempt(
      equation,
      [
        {
          equation: { ...equation, equation_type: "EXPLICIT_FN", rhs_expression: rhs },
          relation: null,
        },
      ],
      { ...inputs, values, ...change },
      bounds,
    );
  const rounded = "Confere, a menos de arredondamento";
  const decay = ode("-k * P");
  const cooling = ode("-k * (P - A)");
  const spring: ParsedEquation = { ...ode("-b*P_dot/m - k*P/m"), equation_type: "ODE_2ND" };
  const car = { m: 300, b: 1200, k: 20_000 };

  it("aceita a constante arredondada, no controle ou na resposta", () => {
    expect(verdict(decay, "10 * e^(-ln(2) / 5.73 * t)", { k: 0.121 }).title).toBe(rounded);
    expect(verdict(decay, "10 * e^(-0.121 * t)", { k: Math.LN2 / 5.73 }).title).toBe(rounded);
    expect(verdict(decay, "10 * e^(-ln(2) / 5.73 * t)", { k: Math.LN2 / 5.73 }).title).toBe("Solução correta");
    // Também quando a equação foi escrita com números.
    expect(verdict(ode("-0.121 * P"), "10 * e^(-ln(2) / 5.73 * t)", {}).title).toBe(rounded);
    expect(verdict(logistic, "87.3 / (1 + 7.7 * e^(-0.5 * t))", { r: 0.5, K: 87.3 }).detail).toContain("até 0,34%");
  });

  it("não confunde um erro pequeno com arredondamento", () => {
    expect(verdict(decay, "10 * e^(-0.125 * t)", { k: 0.121 }).status).toBe("wrong");
    const extra = "20 + 70 * e^(-0.067 * t) + 0.01 * t";
    expect(verdict(cooling, extra, { k: 0.067, A: 20 }, { y0: 90, tMax: 60 }).status).toBe("wrong");
    // A força muda a curva em menos de 1%, mas esquecê-la não é arredondar.
    const forced = { ...spring, rhs_expression: "F * cos(t) - 4 * P" };
    const start = { y0: 100, v0: 0, tMax: 30 };
    expect(verdict(forced, "100 * cos(2 * t)", { F: 1 }, start).status).toBe("wrong");
    expect(verdict(forced, "(100 - 1 / 3) * cos(2 * t) + cos(t) / 3", { F: 1 }, start).status).toBe("correct");
  });

  it("mede a velocidade inicial mesmo com aceleração alta", () => {
    const start = { y0: 10, v0: 0, tMax: 3 };
    const w = "sqrt(188 / 3)";
    const exact = `10 * e^(-2 * t) * (cos(${w} * t) + 2 / ${w} * sin(${w} * t))`;
    expect(verdict(spring, exact, car, start).title).toBe("Solução correta");
    expect(verdict(spring, "10 * e^(-2 * t) * (cos(7.92 * t) + 0.253 * sin(7.92 * t))", car, start).title).toBe(rounded);
    const still = verdict(spring, "10 * e^(-2 * t) * cos(7.92 * t)", car, start);
    expect(still.title).toBe("Satisfaz a equação, mas com outra velocidade inicial");
    expect(still.detail).toContain("P'(0) = -20,");
  });

  it("vale para a solução geral e para a equação reescrita", () => {
    expect(verdict(decay, "C * e^(-0.121 * t)", { k: Math.LN2 / 5.73 })).toMatchObject({
      status: "partial", title: "Solução geral correta, a menos de arredondamento",
    });
    const near = evaluateAttempt(decay, [{ equation: ode("-0.121 * P"), relation: null }], { ...inputs, values: { k: 0.12097 } }, bounds);
    expect(near.title).toBe("Equivale à equação do modelo, a menos de arredondamento");
    const far = evaluateAttempt(decay, [{ equation: ode("-0.121 * P - 0.1"), relation: null }], { ...inputs, values: { k: 0.12097 } }, bounds);
    expect(far.status).toBe("wrong");
  });
});
