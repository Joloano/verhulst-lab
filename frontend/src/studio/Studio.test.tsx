import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, User } from "../api/classrooms";
import type { ParsedEquation } from "../api/math";
import { Studio } from "./Studio";

const { react } = vi.hoisted(() => ({ react: vi.fn() }));
vi.mock("plotly.js-basic-dist-min", () => ({
  default: { react, purge: vi.fn(), toImage: vi.fn(), relayout: vi.fn() },
}));
vi.mock("../math/MathField", () => ({
  MathField: (props: { value: string; label: string; onChange: (v: string) => void }) => (
    <input
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

const parameter = (name: string, value: number, max: number) => ({
  name, default: value, min: 0, max, step: 0.01,
});
const logistic: ParsedEquation = {
  equation_type: "ODE_1ST",
  dependent_var: "P",
  independent_var: "t",
  rhs_expression: "r * P * (1 - P / K)",
  analytic_closed_form: "K / (1 + ((K - P0) / P0) * exp(-r * t))",
  detected_parameters: [parameter("r", 0.5, 3), parameter("K", 100, 500)],
};
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  react.mockClear();
  localStorage.clear();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => Response.json(logistic));
  vi.stubGlobal("fetch", fetchMock);
});

it("gera sliders e diagnóstico a partir da equação lida", async () => {
  render(<Studio />);
  expect(await screen.findByRole("slider", { name: "r" })).toHaveValue("0.5");
  expect(screen.getByRole("slider", { name: "P0" })).toBeInTheDocument();
  expect(screen.getByRole("row", { name: /Inflexão P = 50, dP\/dt = 12,5/ })).toBeInTheDocument();
  await waitFor(() => expect(react).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Baixar PDF" })).toBeEnabled();
});

it("recalcula no cliente ao mover um slider, sem nova requisição", async () => {
  render(<Studio />);
  const slider = await screen.findByRole("slider", { name: "K" });
  const requests = fetchMock.mock.calls.length;
  fireEvent.change(slider, { target: { value: "200" } });
  expect(screen.getByRole("row", { name: /Equilíbrios .*P = 200 \(estável\)/ })).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(requests);
});

it("mostra o erro do servidor, bloqueia a exportação e permite tentar de novo", async () => {
  fetchMock.mockImplementationOnce(async () =>
    Response.json({ detail: "Função não permitida: foo." }, { status: 422 }),
  );
  render(<Studio />);
  expect(await screen.findByText("Função não permitida: foo.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Baixar PDF" })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
  expect(await screen.findByRole("slider", { name: "r" })).toBeInTheDocument();
});

it("troca de vista pelo teclado", async () => {
  render(<Studio />);
  await screen.findByRole("slider", { name: "r" });
  screen.getByRole("tab", { name: "Evolução P(t)" }).focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(screen.getByRole("tab", { name: "Linha de Fase" })).toHaveFocus();
  expect(screen.getByRole("tab", { name: "Linha de Fase" })).toHaveAttribute("aria-selected", "true");
});

it("explica os parâmetros do modelo e restaura os valores", async () => {
  render(<Studio />);
  const slider = await screen.findByRole("slider", { name: "K" });
  expect(screen.getByText("capacidade")).toBeInTheDocument();
  fireEvent.change(slider, { target: { value: "200" } });
  await userEvent.click(screen.getByRole("button", { name: "Restaurar valores" }));
  expect(screen.getByRole("slider", { name: "K" })).toHaveValue("100");
});

it("não inventa significado para parâmetros de outra equação", async () => {
  fetchMock.mockImplementation(async () =>
    Response.json({ ...logistic, rhs_expression: "r * P - K", analytic_closed_form: null }),
  );
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  expect(screen.queryByText("capacidade")).not.toBeInTheDocument();
  expect(screen.getByText("valor inicial")).toBeInTheDocument();
});

it("recupera o rascunho ao voltar e permite descartá-lo", async () => {
  const user: User = { id: "u", name: "Ana", role: "STUDENT", email: "a@example.com", registration: "20260001", must_change_password: false, created_by_id: null  };
  const classroom: Classroom = {
    id: "c", title: "EDO", description: "", invite_code: "EDO-7K2M",
    professor: { id: "p", name: "Helena", role: "PROFESSOR" },
  };
  const first = render(<Studio user={user} classroom={classroom} />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.type(screen.getByRole("textbox", { name: "Passos da resolução" }), "meus passos");
  fireEvent.change(screen.getByRole("slider", { name: "K" }), { target: { value: "300" } });
  await waitFor(() => expect(localStorage.length).toBe(1));
  await waitFor(() => expect(JSON.stringify(localStorage)).toContain("300"));
  first.unmount();

  const second = render(<Studio user={user} classroom={classroom} />);
  expect(await screen.findByRole("slider", { name: "K" })).toHaveValue("300");
  expect(screen.getByRole("textbox", { name: "Passos da resolução" })).toHaveValue("meus passos");
  await userEvent.click(screen.getByRole("button", { name: "Começar de novo" }));
  expect(screen.getByRole("textbox", { name: "Passos da resolução" })).toHaveValue("");
  second.unmount();

  // Outra pessoa no mesmo computador não vê o rascunho.
  render(<Studio user={{ ...user, id: "v" }} classroom={classroom} />);
  await screen.findByRole("slider", { name: "K" });
  expect(screen.queryByRole("button", { name: "Começar de novo" })).not.toBeInTheDocument();
});
