import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, Exercise, User } from "../api/classrooms";
import type { ParsedEquality, ParsedEquation } from "../api/math";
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

it("mostra o erro da equação e bloqueia a exportação", async () => {
  fetchMock.mockImplementationOnce(async () =>
    Response.json({ detail: "Função não permitida: foo." }, { status: 422 }),
  );
  render(<Studio />);
  expect(await screen.findByText("Função não permitida: foo.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Baixar PDF" })).toBeDisabled();
  // A mesma equação daria o mesmo erro.
  expect(screen.queryByRole("button", { name: "Tentar de novo" })).not.toBeInTheDocument();
});

it("permite tentar de novo quando o servidor não respondeu", async () => {
  fetchMock.mockImplementationOnce(async () => new Response("", { status: 502 }));
  render(<Studio />);
  await userEvent.click(await screen.findByRole("button", { name: "Tentar de novo" }));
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

const explicit = (rhs: string): ParsedEquality => ({
  equation: {
    ...logistic, equation_type: "EXPLICIT_FN", rhs_expression: rhs, analytic_closed_form: null, isolated_latex: null,
  },
  relation: null,
});
const relation = (left: string, right: string): ParsedEquality => {
  const side = (expression: string) => [{ kind: "value" as const, expression, variable: null }];
  return { equation: null, relation: { left: side(left), right: side(right) } };
};
/** Responde pela equação do Estúdio e pelos passos, pelo que foi escrito em cada um. */
function readSteps(steps: Record<string, ParsedEquality[]>) {
  fetchMock.mockImplementation(async (url, init) => {
    if (!String(url).endsWith("/math/step")) return Response.json(logistic);
    const { latex } = JSON.parse(String(init?.body)) as { latex: string };
    return Response.json(steps[latex] ?? []);
  });
}
const stepRequests = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/math/step"));

it("confere a solução do aluno, desenha a curva e reavalia ao mover um controle", async () => {
  readSteps({ "P(t)=...": [explicit("100 / (1 + 9 * e^(-r * t))")] });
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

it("confere todos os passos de uma vez e aponta o primeiro que deixa de valer", async () => {
  readSteps({
    "a=1": [relation("ln(P / (K - P))", "r * t + C")],
    "b=2": [relation("P / (K - P)", "A * e^(2 * r * t)")],
    "c=3": [relation("P", "2 * P")],
    "d=4": [relation("P / (K - P)", "A * e^(r * t)")],
  });
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  const write = async (number: number, latex: string) => {
    await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
    fireEvent.change(screen.getByLabelText(`Passo ${number}, conta`), { target: { value: latex } });
  };
  await write(1, "a=1");
  expect(screen.queryByRole("button", { name: "Conferir todos os passos" })).not.toBeInTheDocument();
  await write(2, "b=2");
  await write(3, "c=3");
  const all = screen.getByRole("button", { name: "Conferir todos os passos" });
  await userEvent.click(all);
  expect(
    await screen.findByText("O passo 2 é o primeiro que deixa de valer. Comece por ele."),
  ).toHaveAttribute("role", "status");
  expect(screen.getByText("Confere")).toBeInTheDocument();
  // Só o primeiro erro vem explicado; o seguinte pode ser consequência dele.
  expect(screen.getByText(/A foi lida como a constante de integração/)).toBeInTheDocument();
  expect(screen.getByText("Os dois lados não são iguais")).toBeInTheDocument();
  expect(screen.queryByText(/^Em P = /)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 3" }));
  expect(screen.getByText(/^Em P = /)).toBeInTheDocument();
  expect(stepRequests()).toHaveLength(3);

  // Corrigido o passo, só ele é lido de novo.
  fireEvent.change(screen.getByLabelText("Passo 2, conta"), { target: { value: "d=4" } });
  expect(screen.queryByText(/é o primeiro que deixa de valer/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Remover passo 3" }));
  await userEvent.click(all);
  expect(await screen.findByText("Todos os passos conferem.")).toBeInTheDocument();
  expect(stepRequests()).toHaveLength(4);
  expect(JSON.parse(String(stepRequests().at(-1)?.[1]?.body))).toEqual({
    latex: "d=4", dependent: "P", independent: "t", order: 1, second: null, has_d: false,
  });
});

it("ignora a leitura de um passo que mudou e apaga tudo quando a equação é outra", async () => {
  let answer: (steps: ParsedEquality[]) => void = () => {};
  const other = { ...logistic, dependent_var: "N", rhs_expression: "r * N", analytic_closed_form: null };
  const equations = async (init?: RequestInit) =>
    Response.json(String(init?.body).includes("dN") ? other : logistic);
  fetchMock.mockImplementation(async (url, init) =>
    String(url).endsWith("/math/step")
      ? Response.json(await new Promise((resolve) => (answer = resolve)))
      : equations(init),
  );
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
  const step = screen.getByLabelText("Passo 1, conta");
  const check = () => userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  fireEvent.change(step, { target: { value: "a=1" } });
  await check();
  expect(screen.getByText("Conferindo…")).toBeInTheDocument();
  fireEvent.change(step, { target: { value: "a=2" } });
  await act(async () => answer([relation("P", "2 * P")]));
  expect(screen.queryByText("Os dois lados não são iguais")).not.toBeInTheDocument();
  await check();
  await act(async () => answer([relation("P", "2 * P")]));
  expect(screen.getByText("Os dois lados não são iguais")).toBeInTheDocument();
  expect(screen.getByText("Passo 1:")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Equação"), { target: { value: "dN/dt=rN" } });
  await waitFor(() => expect(screen.queryByText("Passo 1:")).not.toBeInTheDocument());
});

it("tenta de novo o passo que não pôde ser lido", async () => {
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "a=1" } });
  fetchMock.mockRejectedValueOnce(new TypeError("sem rede"));
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByText("Este passo não dá para conferir")).toBeInTheDocument();
  readSteps({ "a=1": [relation("ln(P / (K - P))", "r * t + C")] });
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByText("Confere")).toBeInTheDocument();
});

it("não entrega o modelo oculto e só mostra o diagnóstico depois que a solução confere", async () => {
  readSteps({ "P(t)=...": [explicit("100 / (1 + 9 * e^(-r * t))")] });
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
  // A linha de fase mostra a taxa, mas quem lê onde ela se anula é a pessoa.
  await userEvent.click(screen.getByRole("tab", { name: "Linha de Fase" }));
  await waitFor(() => expect(drawn()).toEqual(["Taxa", "Fluxo", "Inflexão"]));
  const written = () => JSON.stringify(react.mock.lastCall?.[1]);
  expect(written()).not.toContain("inflexão em");
  await userEvent.click(screen.getByRole("tab", { name: "Evolução P(t)" }));

  await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "P(t)=..." } });
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByRole("row", { name: /Equilíbrios/ })).toBeInTheDocument();
  expect(screen.queryByText(waiting)).not.toBeInTheDocument();
  await waitFor(() => expect(drawn()).toContain("Analítica"));

  await userEvent.click(screen.getByRole("tab", { name: "Linha de Fase" }));
  await waitFor(() => expect(drawn()).toContain("Equilíbrio estável"));
  expect(written()).toContain("inflexão em");

  // Conferida uma vez, a resposta não some ao explorar outros valores.
  fireEvent.change(screen.getByRole("slider", { name: "K" }), { target: { value: "200" } });
  expect(screen.getByRole("row", { name: /Equilíbrios/ })).toBeInTheDocument();
});

it("em um sistema, libera o diagnóstico quando conferir a relação que vale na órbita", async () => {
  const system: ParsedEquation = {
    ...logistic, equation_type: "SYSTEM", dependent_var: "x", analytic_closed_form: null,
    rhs_expression: "a * x - b * x * y",
    second: { dependent_var: "y", rhs_expression: "-c * y + d * x * y" },
    detected_parameters: ["a", "b", "c", "d"].map((name) => parameter(name, 0.1, 2)),
  };
  const steps: Record<string, ParsedEquality[]> = {
    "a=1": [relation("y_dot / x_dot", "(-c * y + d * x * y) / (a * x - b * x * y)")],
    "b=2": [relation("x * (a - b * y)", "0")],
    "c=3": [relation("a * ln(y) - b * y + c * ln(x) - d * x", "C")],
  };
  const withoutD = {
    ...system, second: { dependent_var: "y", rhs_expression: "-c * y + k * x * y" },
    detected_parameters: ["a", "b", "c", "k"].map((name) => parameter(name, 0.1, 2)),
  };
  fetchMock.mockImplementation(async (url, init) => {
    const body = JSON.parse(String(init?.body)) as { latex: string };
    if (!String(url).endsWith("/math/step")) {
      return Response.json(body.latex.includes("kxy") ? withoutD : system);
    }
    // Com d entre as constantes, o servidor precisa saber que dx pode ser d vezes x.
    expect(body).toMatchObject({ dependent: "x", second: "y", independent: "t", has_d: true });
    return Response.json(steps[body.latex] ?? []);
  });
  render(<Studio seed={seedFromExercise(hidden())} />);
  // Sem ninguém escolher, a segunda função não começa em zero: sem predadores, nada aconteceria.
  await userEvent.click(screen.getByRole("button", { name: "Segunda equação" }));
  fireEvent.change(screen.getByLabelText("Segunda equação"), { target: { value: "y'=..." } });
  expect(await screen.findByRole("slider", { name: "y0" })).toHaveValue("1");
  expect(screen.getByRole("slider", { name: "x0" })).toHaveValue("2");
  fireEvent.change(screen.getByRole("slider", { name: "y0" }), { target: { value: "0.5" } });
  await userEvent.click(screen.getByRole("button", { name: "Restaurar valores" }));
  expect(screen.getByRole("slider", { name: "y0" })).toHaveValue("1");
  const waitingOrbit = /quando conferir uma relação entre x e y que valha em toda a órbita\./;
  expect(screen.getByText(waitingOrbit)).toBeInTheDocument();
  const drawn = () => (react.mock.lastCall?.[1] as { name: string }[]).map(({ name }) => name);
  await userEvent.click(screen.getByRole("tab", { name: "Plano de Fase" }));
  await waitFor(() => expect(drawn()).toEqual(["Direções", "(x, y)", "Sentido", "Início"]));

  const check = async (number: number, latex: string, title: string) => {
    await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
    fireEvent.change(screen.getByLabelText(`Passo ${number}, conta`), { target: { value: latex } });
    await userEvent.click(screen.getByRole("button", { name: `Conferir passo ${number}` }));
    expect(await screen.findByText(title)).toBeInTheDocument();
  };
  await check(1, "a=1", "Equivale à equação do modelo");
  await check(2, "b=2", "Equação dos equilíbrios");
  expect(screen.getByText(waitingOrbit)).toBeInTheDocument();
  await check(3, "c=3", "Confere");
  expect(screen.queryByText(waitingOrbit)).not.toBeInTheDocument();
  await waitFor(() => expect(drawn()).toContain("Equilíbrio: centro"));
  expect(screen.getByRole("row", { name: /Equilíbrios no gráfico .*\(1; 1\), centro/ })).toBeInTheDocument();

  // Sem d entre as constantes, dx volta a ser um diferencial, e a leitura dos passos já não vale.
  fireEvent.change(screen.getByLabelText("Segunda equação"), { target: { value: "y'=-cy+kxy" } });
  await waitFor(() => expect(screen.queryByText("Passo 3:")).not.toBeInTheDocument());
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

it("explica quando um passo não pode ser conferido", async () => {
  render(<Studio />);
  await screen.findByRole("slider", { name: "K" });
  await userEvent.click(screen.getByRole("button", { name: "Digitar conta" }));
  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "K > 0" } });
  const refuse = (detail: string) =>
    fetchMock.mockImplementationOnce(async () => Response.json({ detail }, { status: 422 }));
  // Sem sinal de igual, não era uma conta: o erro de leitura só confundiria.
  refuse("Caractere não permitido: '>'.");
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByText(/^Dá para conferir a separação .* e a solução P\(t\)\.$/)).toBeInTheDocument();
  expect(screen.queryByText(/Caractere/)).not.toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Passo 1, conta"), { target: { value: "\\int P=1" } });
  refuse("Falta dizer em relação a quê se integra, como em dt.");
  await userEvent.click(screen.getByRole("button", { name: "Conferir passo 1" }));
  expect(await screen.findByText(/^Falta dizer em relação a quê se integra/)).toBeInTheDocument();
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
