import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, Exercise, User } from "../api/classrooms";
import type { ParsedEquation } from "../api/math";
import * as ink from "../writing/ink";
import { FakeDrafts } from "./fakeDrafts";
import { seedFromExercise } from "./seed";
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
  analytic_closed_form: "K / (1 + ((K - P0) / P0) * exp(-r * t))", isolated_latex: null,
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
  const user: User = { id: "u", name: "Ana", role: "STUDENT", email: "a@example.com", registration: "20260001", must_change_password: false, created_by_id: null, muted_notices: []  };
  const classroom: Classroom = {
    id: "c", title: "EDO", description: "", invite_code: "EDO-7K2M", archived_at: null,
    professor: { id: "p", name: "Helena", role: "PROFESSOR" },
  };
  const drafts = new FakeDrafts();
  fetchMock.mockImplementation(
    async (input, init) => drafts.answer(String(input), init) ?? Response.json(logistic),
  );
  const first = render(<Studio user={user} classroom={classroom} />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.click(screen.getByRole("button", { name: "Explicar" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Passo 1, explicação" }), "meus passos");
  fireEvent.change(screen.getByRole("slider", { name: "K" }), { target: { value: "300" } });
  first.unmount();
  await waitFor(() =>
    expect(drafts.work("livre")).toMatchObject({ snapshot: { values: { K: 300 } } }),
  );
  expect(localStorage).toHaveLength(0);

  const second = render(<Studio user={user} classroom={classroom} />);
  expect(await screen.findByRole("slider", { name: "K" })).toHaveValue("300");
  expect(screen.getByRole("textbox", { name: "Passo 1, explicação" })).toHaveValue("meus passos");
  await userEvent.click(screen.getByRole("button", { name: "Começar de novo" }));
  expect(screen.queryByRole("textbox", { name: /Passo 1/ })).not.toBeInTheDocument();
  second.unmount();
  await waitFor(() => expect(drafts.stored.size).toBe(0));

  // O que ficou sem enviar neste computador não aparece a outra pessoa.
  drafts.network = "offline";
  const third = render(<Studio user={user} classroom={classroom} />);
  fireEvent.change(await screen.findByRole("slider", { name: "K" }), { target: { value: "300" } });
  third.unmount();
  expect(JSON.stringify(localStorage)).toContain("300");
  render(<Studio user={{ ...user, id: "v" }} classroom={classroom} />);
  await screen.findByRole("slider", { name: "K" });
  expect(screen.queryByRole("button", { name: "Começar de novo" })).not.toBeInTheDocument();
});

const explicit = (rhs: string): ParsedEquation => ({
  ...logistic, equation_type: "EXPLICIT_FN", rhs_expression: rhs, analytic_closed_form: null, isolated_latex: null,
});

it("confere a solução do aluno, desenha a curva e reavalia ao mover um controle", async () => {
  fetchMock.mockImplementation(async (_, init) => {
    const { latex } = JSON.parse(String(init?.body)) as { latex: string };
    return Response.json(latex.startsWith("P(t)") ? explicit("100 / (1 + 9 * e^(-r * t))") : logistic);
  });
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "P(t)=..." } });
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByText("Solução correta")).toBeInTheDocument();
  expect(screen.getByText("Sua solução")).toBeInTheDocument();

  // Com K = 100 fixo no que foi escrito, ela deixa de valer para K = 200.
  fireEvent.change(screen.getByRole("slider", { name: "K" }), { target: { value: "200" } });
  expect(screen.getByText("Ainda não satisfaz a equação")).toBeInTheDocument();

  // Editar o passo apaga o veredito antigo.
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "P(t)=1" } });
  expect(screen.queryByText("Ainda não satisfaz a equação")).not.toBeInTheDocument();
  expect(screen.queryByText("Sua solução")).not.toBeInTheDocument();
});

const hidden = (change: Partial<Exercise> = {}): Exercise => ({
  type: "EXERCISE", id: "e", classroom_id: "c", title: "Lago", statement_md: "Escreva um modelo.",
  author: { id: "p", name: "Helena", role: "PROFESSOR" }, canonical_latex: null, default_params: {},
  model_hidden: true, round: null, attachments: [], created_at: "2026-12-23T12:00:00Z", ...change,
});
const waiting = /A solução exata, os equilíbrios e os erros aparecem quando a sua solução conferir/;

it("não entrega o modelo oculto e só mostra o diagnóstico depois que a solução confere", async () => {
  fetchMock.mockImplementation(async (_, init) => {
    const { latex } = JSON.parse(String(init?.body)) as { latex: string };
    return Response.json(latex.startsWith("P(t)") ? explicit("100 / (1 + 9 * e^(-r * t))") : logistic);
  });
  render(<Studio seed={seedFromExercise(hidden())} />);
  expect(screen.getByText("Chegar a ela faz parte do problema")).toBeInTheDocument();
  expect(screen.queryByLabelText("Modelo")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Equação")).toHaveValue("");
  expect(fetchMock).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("Equação"), { target: { value: "P'=rP(1-P/K)" } });
  await screen.findByRole("slider", { name: "K" });
  expect(screen.getByText(waiting)).toBeInTheDocument();
  expect(screen.queryByRole("row", { name: /Equilíbrios/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Analítica" })).not.toBeInTheDocument();
  const drawn = () => (react.mock.lastCall?.[1] as { name: string }[]).map(({ name }) => name);
  await waitFor(() => expect(drawn()).toEqual(["Euler", "RK4"]));

  await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "P(t)=..." } });
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByRole("row", { name: /Equilíbrios/ })).toBeInTheDocument();
  expect(screen.queryByText(waiting)).not.toBeInTheDocument();
  await waitFor(() => expect(drawn()).toContain("Analítica"));

  // Conferida uma vez, a resposta não some ao explorar outros valores.
  fireEvent.change(screen.getByRole("slider", { name: "K" }), { target: { value: "200" } });
  expect(screen.getByRole("row", { name: /Equilíbrios/ })).toBeInTheDocument();
});

it("mostra tudo quando o prazo termina, e sempre ao professor", async () => {
  const round = { id: "r", title: "Rodada 1", deadline: "2020-01-01T12:00:00Z", is_open: false };
  const first = render(<Studio seed={seedFromExercise(hidden({ round }))} />);
  fireEvent.change(screen.getByLabelText("Equação"), { target: { value: "P'=rP(1-P/K)" } });
  expect(await screen.findByRole("row", { name: /Equilíbrios/ })).toBeInTheDocument();
  first.unmount();

  render(<Studio seed={seedFromExercise(hidden({ canonical_latex: "P'=rP(1-P/K)" }))} />);
  expect(await screen.findByRole("row", { name: /Equilíbrios/ })).toBeInTheDocument();
  expect(screen.getByLabelText("Modelo")).toBeInTheDocument();
});

it("explica quando um passo intermediário não pode ser conferido", async () => {
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "\\int dP" } });
  fetchMock.mockImplementationOnce(async () =>
    Response.json({ detail: "Comando LaTeX não permitido: \\int." }, { status: 422 }),
  );
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByText("Este passo não dá para conferir")).toBeInTheDocument();
  expect(screen.queryByText(/Comando LaTeX/)).not.toBeInTheDocument();
});

it("lê a equação escrita à mão, deixa corrigir e a leva ao gráfico", async () => {
  vi.spyOn(ink, "inkToPng").mockResolvedValue(new Blob(["png"]));
  HTMLElement.prototype.setPointerCapture = vi.fn();
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.click(screen.getByRole("button", { name: "Escrever equação à mão" }));
  const read = screen.getByRole("button", { name: "Ler o que escrevi" });
  expect(read).toBeDisabled();
  const pad = screen.getByRole("img", { name: "Área para escrever a conta à mão" });
  fireEvent.pointerDown(pad, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(pad, { pointerId: 1, clientX: 60, clientY: 40 });
  fireEvent.pointerUp(pad, { pointerId: 1 });
  fetchMock.mockImplementationOnce(async () =>
    Response.json({ raw_latex: "P'=rP", confidence: 0.5, parsed_math: logistic, warnings: ["Leitura incerta."] }),
  );
  await userEvent.click(read);
  expect(await screen.findByText("Leitura incerta.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Conta lida"), { target: { value: "P'=2P" } });
  await userEvent.click(screen.getByRole("button", { name: "Usar esta conta" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Equação")).toHaveValue("P'=2P");
});
