import { expect, it } from "vitest";

import { compileExpression } from "../engine/evaluator";
import { integrateRk4 } from "../engine/integrators";
import { coefficients, seriesSolution } from "../engine/pde";
import { motionByRk4 } from "../engine/secondOrder";
import { PRESETS } from "../lab/presets";
import { latexToSvg } from "../math/latex";
import { problemParams, PROBLEMS, STAGES } from "./catalog";

const variables = /\\frac\{d(?:\^\{2\})?(\w)\}\{d(\w)/;

it.each(PROBLEMS.filter((p) => !p.field).map((problem) => [problem.id, problem] as const))(
  "o gabarito de %s confere com a solução numérica do modelo",
  (_, problem) => {
    const preset = PRESETS.find((p) => p.id === problem.presetId);
    const [, y = "", t = ""] = variables.exec(preset?.latex ?? "") ?? [];
    const { values, y0, v0 } = problemParams(problem);
    const secondOrder = preset?.latex.includes("^{2}") ?? false;
    const defaults = { r: 0.5, K: 100 };
    const f = compileExpression(preset?.rhs ?? "", t, y, `${y}_dot`).bind({ ...defaults, ...values });
    for (const { t: instant, y: expected } of problem.checks) {
      const range = { dt: instant / 1000, tMax: instant };
      const { y: path } = secondOrder
        ? motionByRk4({ f, y0, v0, ...range })
        : integrateRk4({ f, y0, ...range });
      const reached = path.at(-1) ?? NaN;
      expect(Math.abs(reached - expected) / expected).toBeLessThan(0.01);
    }
  },
);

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
    for (const [, latex = ""] of `${statement}\n${answer}`.matchAll(/\$([^$]+)\$/g)) {
      expect(latexToSvg(latex), latex).not.toBeNull();
    }
  }
  for (const { id } of STAGES) expect(PROBLEMS.some((p) => p.stage === id)).toBe(true);
});
