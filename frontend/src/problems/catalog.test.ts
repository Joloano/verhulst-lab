import { expect, it } from "vitest";

import { compileExpression } from "../engine/evaluator";
import { integrateRk4 } from "../engine/integrators";
import { PRESETS } from "../lab/presets";
import { latexToSvg } from "../math/latex";
import { problemParams, PROBLEMS, STAGES } from "./catalog";

const variables = /\\frac\{d(\w)\}\{d(\w)\}/;

it.each(PROBLEMS.map((problem) => [problem.id, problem] as const))(
  "o gabarito de %s confere com a solução numérica do modelo",
  (_, problem) => {
    const preset = PRESETS.find((p) => p.id === problem.presetId);
    const [, y = "", t = ""] = variables.exec(preset?.latex ?? "") ?? [];
    const { values, y0 } = problemParams(problem);
    const defaults = { r: 0.5, K: 100 };
    const f = compileExpression(preset?.rhs ?? "", t, y).bind({ ...defaults, ...values });
    for (const { t: instant, y: expected } of problem.checks) {
      const { y: path } = integrateRk4({ f, y0, dt: instant / 1000, tMax: instant });
      const reached = path.at(-1) ?? NaN;
      expect(Math.abs(reached - expected) / expected).toBeLessThan(0.01);
    }
  },
);

it("todas as fórmulas são exibíveis, e toda etapa tem problemas", () => {
  for (const { statement, answer } of PROBLEMS) {
    for (const [, latex = ""] of `${statement}\n${answer}`.matchAll(/\$([^$]+)\$/g)) {
      expect(latexToSvg(latex), latex).not.toBeNull();
    }
  }
  for (const { id } of STAGES) expect(PROBLEMS.some((p) => p.stage === id)).toBe(true);
});
