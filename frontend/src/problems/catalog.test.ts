import { describe, expect, it } from "vitest";

import type { ParsedEquation } from "../api/math";
import { coefficients, seriesSolution } from "../engine/pde";
import { evaluateAttempt } from "../lab/attempt";
import { presetGroup, PRESETS } from "../lab/presets";
import { simulate } from "../lab/simulation";
import { latexToSvg } from "../math/latex";
import { type Problem, problemParams, PROBLEMS, STAGES } from "./catalog";

const variables = /\\frac\{d(?:\^\{2\})?(\w)\}\{d(\w)/;

/** Equação do modelo, como o servidor a devolve. */
function modelOf(problem: Problem): ParsedEquation {
  const preset = PRESETS.find((p) => p.id === problem.presetId);
  if (!preset) throw new Error("modelo inexistente");
  const [[y, t] = ["", ""], [other] = [""]] = [
    ...preset.latex.matchAll(new RegExp(variables, "g")),
  ].map(([, name = "", variable = ""]) => [name, variable] as const);
  const [rhs = "", second = ""] = preset.rhs.split("; ");
  const kinds = { first: "ODE_1ST", second: "ODE_2ND", system: "SYSTEM" } as const;
  const kind = kinds[presetGroup(preset)];
  return {
    equation_type: kind,
    dependent_var: y,
    independent_var: t,
    rhs_expression: rhs,
    second: kind === "SYSTEM" ? { dependent_var: other, rhs_expression: second } : null,
    analytic_closed_form: null,
    isolated_latex: null,
    detected_parameters: [],
  };
}

function inputsOf(problem: Problem) {
  const params = problemParams(problem);
  return { ...params, values: { r: 0.5, K: 100, ...params.values } };
}

const EXACT = "Solução correta";
const ROUNDED = "Confere, a menos de arredondamento";

/**
 * O que o aluno escreveria ao resolver cada problema. O teste do parser, no backend, lê esta
 * tabela e confere que `latex` vira `rhs`.
 */
const SOLUTIONS = [
  {
    problem: "fossil", title: EXACT,
    latex: String.raw`N(t)=100e^{-\frac{\ln 2}{5{,}73}t}`,
    rhs: "100 * e^(-ln(2) / 5.73 * t)",
  },
  {
    problem: "fossil", title: EXACT,
    latex: String.raw`N(t)=100\cdot 2^{-t/5{,}73}`,
    rhs: "100 * 2^(-t / 5.73)",
  },
  {
    problem: "fossil", title: ROUNDED,
    latex: String.raw`N(t)=100e^{-0{,}121t}`,
    rhs: "100 * e^(-0.121 * t)",
  },
  {
    problem: "coffee", title: EXACT,
    latex: String.raw`T(t)=20+70e^{-\frac{\ln(7/5)}{5}t}`,
    rhs: "20 + 70 * e^(-ln(7 / 5) / 5 * t)",
  },
  {
    problem: "coffee", title: ROUNDED,
    latex: String.raw`T(t)=20+70e^{-0{,}067t}`,
    rhs: "20 + 70 * e^(-0.067 * t)",
  },
  {
    problem: "reaction", title: EXACT,
    latex: String.raw`X(t)=\frac{6000\left(1-e^{-0{,}8t}\right)}{100-60e^{-0{,}8t}}`,
    rhs: "6000 * (1 - e^(-0.8 * t)) / (100 - 60 * e^(-0.8 * t))",
  },
  {
    problem: "tank", title: EXACT,
    latex: String.raw`Q(t)=200\left(1-e^{-t/20}\right)`,
    rhs: "200 * (1 - e^(-t / 20))",
  },
  {
    problem: "parachute", title: EXACT,
    latex: String.raw`v(t)=\frac{196}{3}\left(1-e^{-0{,}15t}\right)`,
    rhs: "196 / 3 * (1 - e^(-0.15 * t))",
  },
  {
    problem: "parachute", title: ROUNDED,
    latex: String.raw`v(t)=65{,}3\left(1-e^{-0{,}15t}\right)`,
    rhs: "65.3 * (1 - e^(-0.15 * t))",
  },
  {
    problem: "circuit", title: EXACT,
    latex: String.raw`I(t)=3\left(1-e^{-2t}\right)`,
    rhs: "3 * (1 - e^(-2 * t))",
  },
  {
    problem: "lake", title: EXACT,
    latex: String.raw`P(t)=\frac{100}{1+9e^{-0{,}5t}}`,
    rhs: "100 / (1 + 9 * e^(-0.5 * t))",
  },
  {
    problem: "suspension", title: EXACT,
    latex: String.raw`x(t)=10e^{-2t}\left(\cos\left(\sqrt{\frac{188}{3}}t\right)+\frac{2}{\sqrt{\frac{188}{3}}}\sin\left(\sqrt{\frac{188}{3}}t\right)\right)`,
    rhs: "10 * e^(-2 * t) * (cos(sqrt(188 / 3) * t) + 2 / sqrt(188 / 3) * sin(sqrt(188 / 3) * t))",
  },
  {
    problem: "suspension", title: ROUNDED,
    latex: String.raw`x(t)=10e^{-2t}\left(\cos 7{,}92t+0{,}253\sin 7{,}92t\right)`,
    rhs: "10 * e^(-2 * t) * (cos(7.92 * t) + 0.253 * sin(7.92 * t))",
  },
  {
    problem: "resonance", title: EXACT,
    latex: String.raw`x(t)=\frac{t}{4}\sin 2t`,
    rhs: "t / 4 * sin(2 * t)",
  },
  {
    problem: "resonance", title: EXACT, values: { w: 1 },
    latex: String.raw`x(t)=\frac{1}{3}\left(\cos t-\cos 2t\right)`,
    rhs: "1 / 3 * (cos(t) - cos(2 * t))",
  },
  {
    problem: "trail", title: EXACT,
    latex: String.raw`y(x)=\frac{-x+\sqrt{16-3x^2}}{2}`,
    rhs: "(-x + sqrt(16 - 3 * x^2)) / 2",
  },
  {
    problem: "footbridge", title: EXACT,
    latex: String.raw`x(t)=\operatorname{degrau}(t-1)\left(1-\cos(\pi(t-1))\right)-\operatorname{degrau}(t-2)\left(1-\cos(\pi(t-2))\right)`,
    rhs: "step(t - 1) * (1 - cos(pi * (t - 1))) - step(t - 2) * (1 - cos(pi * (t - 2)))",
  },
] as const;

it.each(PROBLEMS.filter((p) => !p.field).map((problem) => [problem.id, problem] as const))(
  "o gabarito de %s confere com a solução numérica do modelo",
  (_, problem) => {
    const { values, y0, v0 } = inputsOf(problem);
    for (const { t: instant, y: expected, second } of problem.checks) {
      const range = { dt: instant / 1000, tMax: instant };
      const result = simulate(modelOf(problem), { values, y0, v0, ...range });
      if (!result.ok || result.data.kind === "explicit") throw new Error("modelo sem solução");
      const { rk4 } = result.data;
      const near = (reached = NaN, wanted: number) =>
        expect(Math.abs((reached - wanted) / wanted)).toBeLessThan(0.01);
      near(rk4.y.at(-1), expected);
      if (second !== undefined) near("v" in rk4 ? rk4.v.at(-1) : undefined, second);
    }
  },
);

describe("conferência das soluções do gabarito", () => {
  const bounds = { tMin: 0, tMax: 1, yMin: 0, yMax: 1 };

  it.each(SOLUTIONS)("$problem: $latex", (solution) => {
    const problem = PROBLEMS.find(({ id }) => id === solution.problem);
    if (!problem) throw new Error("problema inexistente");
    const equation = modelOf(problem);
    const written = { ...equation, equation_type: "EXPLICIT_FN", rhs_expression: solution.rhs } as const;
    const inputs = inputsOf(problem);
    Object.assign(inputs.values, "values" in solution ? solution.values : {});
    const step = [{ equation: written, relation: null }];
    expect(evaluateAttempt(equation, step, inputs, bounds)).toMatchObject({
      status: "correct", title: solution.title,
    });
  });

  it("cobre todo problema com solução em fórmula", () => {
    // Pesca, pêndulo e sistemas pedem uma análise, não uma fórmula; calor e corda não são conferidos.
    const without = PROBLEMS.filter((p) => !SOLUTIONS.some((s) => s.problem === p.id));
    expect(without.map(({ id }) => id)).toEqual([
      "fishing", "pendulum", "adriatic", "flu", "bar", "string",
    ]);
  });
});

it("os gabaritos de calor e de corda conferem com a série", () => {
  const studies = PROBLEMS.filter((p) => p.field);
  expect(studies).toHaveLength(2);
  for (const { field, checks } of studies) {
    if (!field) continue;
    const { length, height, peak, ends } = field;
    const top = peak * length;
    const start = (x: number) =>
      field.shape === "constant"
        ? height
        : height * (x < top ? x / top : (length - x) / (length - top));
    const u = seriesSolution(coefficients(start, length, ends, 50), field);
    for (const { t, y, x = 0 } of checks) expect(Math.abs(u(x, t) - y) / Math.abs(y)).toBeLessThan(0.02);
  }
});

it("todas as fórmulas são exibíveis, e toda etapa tem problemas", () => {
  for (const { statement, answer } of PROBLEMS) {
    for (const [, latex = ""] of `${statement}\n${answer}`.matchAll(/\$\$?([^$]+)\$\$?/g)) {
      expect(latexToSvg(latex), latex).not.toBeNull();
    }
  }
  for (const { id } of STAGES) expect(PROBLEMS.some((p) => p.stage === id)).toBe(true);
});
