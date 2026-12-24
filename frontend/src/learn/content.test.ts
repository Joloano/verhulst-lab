import { describe, expect, it } from "vitest";

import type { ParsedEquation } from "../api/math";
import { compileExpression } from "../engine/evaluator";
import { latexToSvg } from "../math/latex";
import {
  checkEquation,
  checkEuler,
  checkHarvest,
  checkNumber,
  CRITICAL_HARVEST,
  eulerError,
  eulerTrajectory,
  FIT_LIMIT,
  harvestTrajectory,
  lakeSolution,
  parseNumber,
  yeastError,
} from "./check";
import { LAKE, LESSONS, YEAST } from "./content";
import type { EquationStep, NumberStep, Step } from "./types";

const steps = LESSONS.flatMap((lesson) => lesson.steps.map((step) => ({ lesson, step })));
const find = <T extends Step>(id: string) => steps.find(({ step }) => step.id === id)?.step as T;
const rate = compileExpression("r * P * (1 - P / K)", "t", "P").bind({ r: LAKE.r, K: LAKE.K });

function parsed(rhs: string, type: ParsedEquation["equation_type"] = "ODE_1ST"): ParsedEquation {
  const { parameters } = compileExpression(rhs, "t", "P");
  return {
    equation_type: type,
    dependent_var: "P",
    independent_var: "t",
    rhs_expression: rhs,
    analytic_closed_form: null,
    isolated_latex: null,
    detected_parameters: parameters.map((name) => ({ name, default: 1, min: 0, max: 1, step: 1 })),
  };
}

describe("conteúdo das aulas", () => {
  it("tem identificadores únicos, aceitos pela API", () => {
    LESSONS.forEach((lesson, i) => {
      expect(lesson.number).toBe(i + 1);
      const ids = lesson.steps.map((step) => step.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(id).toMatch(/^[a-z0-9-]{1,40}$/);
    });
  });

  it("dá retorno em toda alternativa e só uma é correta", () => {
    for (const { step } of steps) {
      if (step.kind !== "choice") continue;
      expect(step.options.filter((option) => option.correct)).toHaveLength(1);
      for (const option of step.options) expect(option.feedback.length).toBeGreaterThan(10);
    }
  });

  it("só usa fórmulas que o MathJax entende", () => {
    for (const lesson of LESSONS) {
      const formulas = JSON.stringify(lesson).matchAll(/\$([^$]+)\$/g);
      for (const [, escaped = ""] of formulas) {
        const latex = JSON.parse(`"${escaped}"`) as string;
        expect(latexToSvg(latex), latex).not.toBeNull();
      }
    }
  });

  it("nenhum erro previsto coincide com a resposta certa", () => {
    for (const { step } of steps) {
      if (step.kind === "number") {
        expect(checkNumber(step, step.answer).correct).toBe(true);
        for (const { value, feedback } of step.mistakes ?? []) {
          expect(checkNumber(step, value)).toEqual({ correct: false, feedback });
        }
      }
      if (step.kind === "equation") {
        expect(checkEquation(step, parsed(step.expected, step.type)).correct).toBe(true);
        for (const { expression, feedback } of step.mistakes ?? []) {
          const verdict = checkEquation(step, parsed(expression, step.type));
          expect(verdict).toEqual({ correct: false, feedback });
        }
      }
    }
  });
});

describe("a matemática das aulas confere com o motor do sistema", () => {
  const answer = (id: string) => find<NumberStep>(id).answer;

  it("aulas 1 a 4", () => {
    expect(answer("taxa-10")).toBe(LAKE.r * 10);
    expect(10 * Math.exp(LAKE.r * 20)).toBeCloseTo(220_265, -1);
    expect(answer("ritmo-50")).toBeCloseTo(rate(0, 50));
    expect(rate(0, answer("mais-rapido"))).toBeCloseTo((LAKE.r * LAKE.K) / 4);
    expect(rate(0, 49)).toBeLessThan(rate(0, 50));
    expect(rate(0, 51)).toBeLessThan(rate(0, 50));
    expect(rate(0, 120)).toBeLessThan(0);
    // Frações parciais em um ponto qualquer.
    expect(1 / (30 * (1 - 30 / 100))).toBeCloseTo(1 / 30 + answer("fracoes") / (100 - 30));
    expect(answer("constante")).toBe((LAKE.K - LAKE.P0) / LAKE.P0);
    expect(lakeSolution(answer("quando"))).toBeCloseTo(50, 8);
  });

  it("aula 5: o melhor ajuste citado é mesmo o melhor", () => {
    expect(yeastError(0.54, 665)).toBeLessThan(4);
    for (const [r, K] of [[0.5, 665], [0.58, 665], [0.54, 630], [0.54, 700]] as const) {
      expect(yeastError(r, K)).toBeGreaterThan(FIT_LIMIT);
    }
    const increases = YEAST.slice(1).map((y, i) => y - (YEAST[i] ?? 0));
    expect(increases.indexOf(Math.max(...increases))).toBe(7); // de 257,3 a 350,7
  });

  it("aula 6: cota limite, equilíbrios e limiar", () => {
    expect(harvestTrajectory(CRITICAL_HARVEST).collapsed).toBe(false);
    expect(harvestTrajectory(CRITICAL_HARVEST + 0.5).collapsed).toBe(true);
    expect(checkHarvest(12.5).correct).toBe(true);
    expect(checkHarvest(12).correct).toBe(false);
    expect(rate(0, answer("novo-equilibrio")) - 8).toBeCloseTo(0);
    expect(rate(0, 20) - 8).toBeCloseTo(0);
    expect(rate(0, 15) - 8).toBeCloseTo(-1.625);
    expect(harvestTrajectory(8).y.at(-1)).toBeCloseTo(80, 3);
  });

  it("aula 7: Euler, seu erro e a oscilação", () => {
    expect(eulerTrajectory(1).y[1]).toBeCloseTo(answer("um-passo"));
    expect(lakeSolution(1)).toBeCloseTo(15.48, 2);
    const ratio = eulerError(0.2) / eulerError(0.1);
    expect(ratio).toBeGreaterThan(1.8);
    expect(ratio).toBeLessThan(2.2);
    const settles = (dt: number) => Math.abs((eulerTrajectory(dt).y.at(-1) ?? 0) - 100) < 5;
    expect(settles(3)).toBe(true);
    expect(settles(4.5)).toBe(false);
    expect(checkEuler(4).correct).toBe(false);
    expect(checkEuler(4.5).correct).toBe(true);
  });
});

describe("conferência das respostas", () => {
  it("lê números como se escreve no Brasil", () => {
    expect(["12,5", " 12.5 ", "25/2", "−3"].map(parseNumber)).toEqual([12.5, 12.5, 12.5, -3]);
    expect(["", "doze", "1/0", "1/2/3", "1e5"].map(parseNumber)).toEqual(Array(5).fill(null));
  });

  it("aceita formas equivalentes da equação", () => {
    const step = find<EquationStep>("logistica");
    for (const rhs of ["r * P - r * P^2 / K", "r / K * P * (K - P)"]) {
      expect(checkEquation(step, parsed(rhs)).correct, rhs).toBe(true);
    }
  });

  it("mostra um caso concreto quando o erro não é previsto", () => {
    const step = find<EquationStep>("logistica");
    expect(checkEquation(step, parsed("r * P * (1 + P / K)")).feedback).toContain("$P=10$");
    expect(checkEquation(step, parsed("a * P")).feedback).toContain("$a$");
    expect(checkEquation(step, parsed("r * t", "EXPLICIT_FN")).feedback).toContain("$dP/dt$");
  });
});
