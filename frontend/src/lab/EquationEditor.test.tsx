import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { EquationEditor } from "./EquationEditor";
import type { Laboratory } from "./useLaboratory";

vi.mock("../math/MathField", () => ({
  MathField: ({ label, value }: { label: string; value: string }) => (
    <input aria-label={label} value={value} readOnly />
  ),
}));

const lab = (isolated_latex: string | null, status: Laboratory["status"] = "ready") =>
  ({
    snapshot: { latex: "L\\frac{dI}{dt}+RI=E" },
    status,
    error: null,
    equation: { isolated_latex },
  }) as unknown as Laboratory;

it("mostra a forma isolada e mantém no campo o que a pessoa digitou", () => {
  const isolated = String.raw`\frac{dI}{dt} = \frac{E - R I}{L}`;
  const view = render(<EquationEditor lab={lab(isolated)} />);
  expect(screen.getByText(/Com a derivada isolada/)).toBeInTheDocument();
  const spoken = "derivada de I em relação a t igual a fração E menos R I sobre L, fim da fração";
  expect(screen.getByRole("img", { name: spoken })).toBeInTheDocument();
  expect(screen.getByLabelText("Equação")).toHaveValue("L\\frac{dI}{dt}+RI=E");
  // Enquanto a próxima é lida, a anterior não fica na tela como se fosse dela.
  view.rerender(<EquationEditor lab={lab(isolated, "loading")} />);
  expect(screen.queryByText(/Com a derivada isolada/)).not.toBeInTheDocument();
});

it("não repete uma equação que já foi escrita isolada", () => {
  render(<EquationEditor lab={lab(null)} />);
  expect(screen.queryByText(/Com a derivada isolada/)).not.toBeInTheDocument();
});
