import { expect, it } from "vitest";

import { newStep, parseSteps, serializeSteps } from "./steps";

const plain = (source: string) => parseSteps(source).map(({ kind, value }) => [kind, value]);

it("separa explicações e contas, inclusive as escritas antes em Markdown", () => {
  const source = "Separe as variáveis:\n\n$$\\int \\frac{dP}{P} = \\int r\\,dt$$\n\nIntegre.";
  expect(plain(source)).toEqual([
    ["text", "Separe as variáveis:"],
    ["math", "\\int \\frac{dP}{P} = \\int r\\,dt"],
    ["text", "Integre."],
  ]);
  expect(serializeSteps(parseSteps(source))).toBe(source);
  expect(plain("$$a=1$$ $$b=2$$")).toEqual([["math", "a=1"], ["math", "b=2"]]);
});

it("não guarda passos vazios nem lacunas do editor", () => {
  const steps = [newStep("math"), newStep("text", "  "), newStep("math", "\\frac{1}{\\placeholder{}}")];
  expect(serializeSteps(steps)).toBe("$$\\frac{1}{{}}$$");
});
