import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { ParsedEquation } from "../api/math";
import { EquationEditor } from "./EquationEditor";
import type { Laboratory } from "./useLaboratory";

vi.mock("../math/MathField", () => ({
  MathField: (props: { label: string; value: string; onChange: (v: string) => void }) => (
    <input
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

const raw = String.raw;
const update = vi.fn();

function lab(
  latex: string,
  change: Partial<Omit<ParsedEquation, "detected_parameters">> & { letters?: string } = {},
  status: Laboratory["status"] = "ready",
) {
  const { letters = "", ...equation } = change;
  return {
    snapshot: { latex },
    status,
    error: null,
    update,
    equation: {
      equation_type: "ODE_1ST",
      dependent_var: "x",
      independent_var: "t",
      rhs_expression: "",
      isolated_latex: null,
      ...equation,
      detected_parameters: [...letters].map((name) => ({
        name,
        default: 1,
        min: 0,
        max: 2,
        step: 1,
      })),
    },
  } as unknown as Laboratory;
}

it("mostra a forma isolada e mantém no campo o que a pessoa digitou", () => {
  const isolated = { isolated_latex: raw`\frac{dI}{dt} = \frac{E - R I}{L}` };
  const written = raw`L\frac{dI}{dt}+RI=E`;
  const view = render(<EquationEditor lab={lab(written, isolated)} />);
  expect(screen.getByText(/Com a derivada isolada/)).toBeInTheDocument();
  const spoken = "derivada de I em relação a t igual a fração E menos R I sobre L, fim da fração";
  expect(screen.getByRole("img", { name: spoken })).toBeInTheDocument();
  expect(screen.getByLabelText("Equação")).toHaveValue(written);
  // Enquanto a próxima é lida, a anterior não fica na tela como se fosse dela.
  view.rerender(<EquationEditor lab={lab(written, isolated, "loading")} />);
  expect(screen.queryByText(/Com a derivada isolada/)).not.toBeInTheDocument();
});

it("não repete uma equação que já foi escrita isolada", () => {
  render(<EquationEditor lab={lab("x'=x")} />);
  expect(screen.queryByText(/Com a derivada isolada/)).not.toBeInTheDocument();
});

it("guarda duas equações como um sistema e volta a uma só", async () => {
  const view = render(<EquationEditor lab={lab("x'=y")} />);
  await userEvent.click(screen.getByRole("button", { name: "Segunda equação" }));
  expect(update).toHaveBeenLastCalledWith({ latex: raw`\begin{cases}x'=y\\\end{cases}` });

  view.rerender(<EquationEditor lab={lab(raw`\begin{cases}x'=y\\\end{cases}`, {}, "error")} />);
  expect(screen.getByLabelText("Equação")).toHaveValue("x'=y");
  fireEvent.change(screen.getByLabelText("Segunda equação"), { target: { value: "y'=-x" } });
  const system = raw`\begin{cases}x'=y\\y'=-x\end{cases}`;
  expect(update).toHaveBeenLastCalledWith({ latex: system });

  view.rerender(<EquationEditor lab={lab(system, { equation_type: "SYSTEM" })} />);
  fireEvent.change(screen.getByLabelText("Equação"), { target: { value: "x'=2y" } });
  expect(update).toHaveBeenLastCalledWith({ latex: raw`\begin{cases}x'=2y\\y'=-x\end{cases}` });
  await userEvent.click(screen.getByRole("button", { name: "Tirar a segunda equação" }));
  expect(update).toHaveBeenLastCalledWith({ latex: "x'=y" });
});

it("avisa quando uma letra de função foi lida como constante, e oferece a equação dela", async () => {
  const written = raw`\frac{dx}{dt}=ax-bxy`;
  const view = render(<EquationEditor lab={lab(written, { letters: "aby" })} />);
  expect(
    screen.getByText(/^y foi lida como um número fixo\. Se ela também muda com t/),
  ).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Escrever a equação de y" }));
  expect(update).toHaveBeenLastCalledWith({
    latex: raw`\begin{cases}\frac{dx}{dt}=ax-bxy\\\frac{dy}{dt}=\end{cases}`,
  });

  const never = (lab_: Laboratory) => {
    view.rerender(<EquationEditor lab={lab_} />);
    expect(screen.queryByText(/foi lida como um número fixo/)).not.toBeInTheDocument();
  };
  never(lab(written, { letters: "ab" }));
  never(lab(written, { letters: "ay", equation_type: "EXPLICIT_FN" }));
  // No tanque, v é a vazão.
  never(lab("", { letters: "cvV", dependent_var: "Q", rhs_expression: "c * v - v / V * Q" }));
  // I é a corrente de um circuito, salvo em uma epidemia.
  never(lab("", { letters: "RI", dependent_var: "Q" }));
  view.rerender(<EquationEditor lab={lab("", { letters: "bI", dependent_var: "S" })} />);
  expect(screen.getByText(/^I foi lida como um número fixo/)).toBeInTheDocument();
});
