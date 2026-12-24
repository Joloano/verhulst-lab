import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import type { ParsedEquation } from "../api/math";
import { Controls, fitRange } from "./Controls";
import { DEFAULT_SNAPSHOT } from "./snapshot";
import type { Laboratory } from "./useLaboratory";

afterEach(() => vi.restoreAllMocks());

const model = (change: Partial<ParsedEquation>, letters: string) =>
  ({
    snapshot: DEFAULT_SNAPSHOT,
    update: vi.fn(),
    setValue: vi.fn(),
    equation: {
      equation_type: "ODE_1ST",
      dependent_var: "x",
      independent_var: "t",
      rhs_expression: letters,
      analytic_closed_form: null,
      isolated_latex: null,
      ...change,
      detected_parameters: [...letters].map((name) => ({
        name,
        default: 1,
        min: 0,
        max: 2,
        step: 0.1,
      })),
    },
  }) as unknown as Laboratory;

const names = () =>
  screen.getAllByRole("slider").map((slider) => slider.getAttribute("aria-label"));

it("troca todos os controles junto com a equação, sem deixar um da anterior", () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const system = {
    equation_type: "SYSTEM",
    second: { dependent_var: "y", rhs_expression: "c * y" },
  } as const;
  const view = render(<Controls lab={model(system, "ab")} />);
  expect(names()).toEqual(["a", "b", "x0", "y0", "dt", "t_max"]);
  view.rerender(<Controls lab={model({ equation_type: "ODE_2ND" }, "k")} />);
  expect(names()).toEqual(["k", "x0", "v0", "dt", "t_max"]);
  view.rerender(<Controls lab={model({ equation_type: "EXPLICIT_FN" }, "A")} />);
  expect(names()).toEqual(["A", "t_max"]);
  expect(errors).not.toHaveBeenCalled();
});

it("em um sistema linear, os controles passam por zero", () => {
  const range = (isLinear: boolean) => {
    const system = {
      equation_type: "SYSTEM",
      second: { dependent_var: "y", rhs_expression: "b * y" },
    } as const;
    const result = { ok: true, data: { kind: "system", isLinear } } as Laboratory["result"];
    const view = render(<Controls lab={{ ...model(system, "a"), result }} />);
    const slider = screen.getByRole("slider", { name: "a" });
    const found = [slider.getAttribute("min"), slider.getAttribute("max")];
    view.unmount();
    return found;
  };
  expect(range(true)).toEqual(["-2", "2"]);
  expect(range(false)).toEqual(["0", "2"]);
});

it("em um modelo conhecido, a faixa parte de zero e acompanha o valor", () => {
  const generic = (name: string) => ({ name, default: 1, min: -10, max: 10, step: 0.1 });
  const lab = model(
    {
      rhs_expression: "a * x - b * x * y",
      equation_type: "SYSTEM",
      second: { dependent_var: "y", rhs_expression: "-c * y + k * x * y" },
    },
    "",
  );
  const parsed = {
    ...lab.equation,
    detected_parameters: ["c", "k"].map(generic),
  } as ParsedEquation;
  const snapshot = { ...DEFAULT_SNAPSHOT, values: { c: 0.6, k: 0 } };
  render(<Controls lab={{ ...lab, equation: parsed, snapshot }} />);
  const range = (name: string) => {
    const slider = screen.getByRole("slider", { name });
    return ["min", "max", "step"].map((key) => Number(slider.getAttribute(key)));
  };
  expect(range("c")).toEqual([0, expect.closeTo(1.8), expect.closeTo(0.001)]);
  // Sem um valor de referência, só os negativos saem.
  expect(range("k")).toEqual([0, 10, 0.1]);
});

it("ajusta a faixa à grandeza do valor", () => {
  const spec = { name: "a", default: 1, min: -10, max: 10, step: 0.1 };
  expect(fitRange(spec, 0)).toBe(spec);
  expect(fitRange(spec, 1)).toBe(spec);
  expect(fitRange({ ...spec, min: 0 }, 0.02)).toMatchObject({
    min: 0,
    max: expect.closeTo(0.06) as number,
  });
  expect(fitRange({ ...spec, min: 0 }, 990)).toMatchObject({ min: 0, max: 3000 });
  expect(fitRange(spec, 40)).toMatchObject({ min: 0, max: 120 });
  expect(fitRange(spec, 40, true)).toMatchObject({ min: -120, max: 120 });
  expect(fitRange({ ...spec, min: 0 }, -40)).toMatchObject({ min: -120, max: 120 });
  // Um passo ou um tempo zero não têm sentido.
  expect(fitRange({ ...spec, min: 0.01 }, 0.02).min).toBeGreaterThan(0);
});
