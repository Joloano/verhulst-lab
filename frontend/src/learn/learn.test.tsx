import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Classroom, User } from "../api/classrooms";
import type {
  AnswerDraft,
  Overview,
  PathId,
  Released,
  StepResponse,
  StudentResponse,
} from "../api/lessons";
import { Lessons } from "./Lessons";
import { DECAY } from "./paths/decay";
import { completeDrawing, drawSegment, EMPTY_DRAWING } from "./sketch";

vi.mock("../math/MathField", () => ({
  MathField: (props: { value: string; label: string; onChange: (v: string) => void }) => (
    <input
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

const professor = { id: "p", name: "Helena", role: "PROFESSOR" as const };
const account = { email: null, registration: "1", must_change_password: false, created_by_id: null, muted_notices: [] };
const student: User = { id: "s", name: "Ana", role: "STUDENT", ...account };
const classroom: Classroom = {
  id: "c", title: "EDO", description: "", invite_code: "EDO-7K2M", archived_at: null, professor,
};
const done = (step: string, lesson = 1, path: PathId = "logistica"): StepResponse => ({
  path, lesson, step, answer: null, solved: true, finished: true, first_try: true,
  attempts: 1, hints_used: 0, feedback: null,
});

let released: Released;
let responses: StepResponse[];
let overview: Overview;
let sent: { path: string; body: AnswerDraft }[];
let failNext: boolean;

beforeEach(() => {
  released = { logistica: 1 };
  responses = [];
  sent = [];
  failNext = false;
  overview = { students: [], responses: [] };
  SVGSVGElement.prototype.setPointerCapture = vi.fn();
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const path = input.replace("/api/v1/classrooms/c/lessons", "");
    if (path === "" && !init.method) return Response.json({ released, responses });
    if (path.endsWith("/overview")) return Response.json(overview);
    const body = JSON.parse(String(init.body)) as AnswerDraft;
    if (failNext) {
      failNext = false;
      return Response.json({ detail: "Sem conexão com o banco." }, { status: 503 });
    }
    sent.push({ path, body });
    if (path === "/release") return Response.json(body);
    const [, of = "", lesson = "", step = ""] = path.split("/");
    return Response.json({
      ...done(step, Number(lesson), of as PathId), ...body, solved: body.correct === true,
    });
  });
});

const open = (user: User) =>
  render(<Lessons user={user} classroom={classroom} onOpenStudio={vi.fn()} />);
const teacher: User = { ...professor, ...account };

it("dá retorno a cada erro, oferece dica e só avança depois de resolver", async () => {
  responses = [done("previsao")];
  open(student);
  expect(await screen.findAllByText("O professor ainda não abriu")).toHaveLength(7);
  await userEvent.click(screen.getByRole("button", { name: "Continuar a aula 1" }));
  const step = screen.getByRole("region", { name: "Etapa 2: Ritmo com 10 mil peixes" });
  const field = within(step).getByRole("textbox");
  await userEvent.type(field, "0,5");
  await userEvent.click(within(step).getByRole("button", { name: "Conferir" }));
  expect(within(step).getByText(/Esse é o ritmo de/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Continuar" })).not.toBeInTheDocument();
  await userEvent.click(within(step).getByRole("button", { name: "Quero uma dica" }));
  expect(within(step).getByText(/2 mil acrescentam 1 mil/)).toBeInTheDocument();
  await userEvent.clear(field);
  await userEvent.type(field, "5");
  await userEvent.click(within(step).getByRole("button", { name: "Conferir" }));
  await userEvent.click(screen.getByRole("button", { name: "Continuar" }));
  expect(screen.getByRole("region", { name: /Etapa 3/ })).toBeInTheDocument();
  expect(sent.map(({ body }) => [body.label, body.correct, body.hints_used])).toEqual([
    ["0,5", false, 0],
    ["5", true, 1],
  ]);
});

it("não prende quem travou: libera a explicação depois de duas tentativas", async () => {
  responses = [done("previsao")];
  open(student);
  await userEvent.click(await screen.findByRole("button", { name: "Continuar a aula 1" }));
  const field = screen.getByRole("textbox");
  await userEvent.type(field, "80");
  await userEvent.click(screen.getByRole("button", { name: "Conferir" }));
  expect(screen.queryByRole("button", { name: /Ver a explicação/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Conferir" }));
  await userEvent.click(screen.getByRole("button", { name: /Ver a explicação/ }));
  expect(screen.getByRole("button", { name: "Continuar" })).toBeInTheDocument();
  expect(sent.at(-1)?.body).toMatchObject({ correct: null, finished: true });
});

it("avisa quando a resposta não foi registrada e permite reenviar", async () => {
  responses = [done("previsao")];
  open(student);
  await userEvent.click(await screen.findByRole("button", { name: "Continuar a aula 1" }));
  failNext = true;
  await userEvent.type(screen.getByRole("textbox"), "5{Enter}");
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Sem conexão com o banco.");
  await userEvent.click(within(alert).getByRole("button", { name: "Tentar de novo" }));
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  expect(sent).toHaveLength(1);
});

it("guarda a previsão desenhada ou escolhida pelo teclado", async () => {
  open(student);
  await userEvent.click(await screen.findByRole("button", { name: "Começar a aula 1" }));
  const area = screen.getByRole("img", { name: /desenhar/ });
  vi.spyOn(area, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 640, 340));
  const save = screen.getByRole("button", { name: "Guardar previsão" });
  expect(save).toBeDisabled();
  fireEvent.pointerDown(area, { pointerId: 1, clientX: 60, clientY: 270 });
  fireEvent.pointerMove(area, { pointerId: 1, clientX: 620, clientY: 60 });
  fireEvent.pointerUp(area, { pointerId: 1 });
  expect(save).toBeEnabled();
  await userEvent.click(screen.getByRole("button", { name: "Apagar" }));
  expect(save).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Sobe e desce" }));
  await userEvent.click(save);
  const { points } = sent[0]?.body.answer as { points: number[] };
  expect(points).toHaveLength(EMPTY_DRAWING.length);
  expect(sent[0]?.body.correct).toBeNull();
});

it("completa o traço entre os pontos", () => {
  const drawing = drawSegment(EMPTY_DRAWING, 20, { t: 5, y: 10 }, { t: 15, y: 30 });
  expect(drawing.filter((v) => v !== null)).toHaveLength(21);
  const full = completeDrawing(drawing);
  expect([full[0], full[20], full[40]]).toEqual([10, 20, 30]);
});

it("professor prepara, abre a aula e nada do que ele responde é registrado", async () => {
  open(teacher);
  await userEvent.click(await screen.findByRole("button", { name: "Abrir para a turma" }));
  expect(sent).toEqual([{ path: "/release", body: { path: "logistica", released: 2 } }]);
  await userEvent.click(screen.getByRole("button", { name: "Preparar aula 2" }));
  expect(screen.getByRole("region", { name: "Roteiro do professor" })).toBeInTheDocument();
  expect(screen.getAllByRole("region", { name: /^Etapa/ })).toHaveLength(6);
  const step = screen.getByRole("region", { name: /Etapa 2/ });
  await userEvent.type(within(step).getByRole("textbox"), "0,75{Enter}");
  expect(within(step).getByLabelText("Concluída")).toBeInTheDocument();
  expect(sent).toHaveLength(1);
});

it("mostra os erros comuns com nomes ocultos e envia devolutiva", async () => {
  const answer = (user_id: string, change: Partial<StudentResponse>): StudentResponse => ({
    ...done("taxa-10"), user_id, wrong_answers: [], ...change,
  });
  overview = {
    students: [{ id: "1", name: "Ana" }, { id: "2", name: "Bruno" }, { id: "3", name: "Caio" }],
    responses: [
      answer("1", { first_try: false, attempts: 3, wrong_answers: ["0,5", "0,5"] }),
      answer("2", { first_try: false, attempts: 2, wrong_answers: ["0,5"] }),
      answer("3", {}),
      answer("1", { step: "com-suas-palavras", lesson: 2, answer: { text: "O freio segura." } }),
    ],
  };
  open(teacher);
  await userEvent.click(await screen.findByRole("button", { name: /como a turma está pensando/ }));
  expect(await screen.findByText("Vale discutir")).toBeInTheDocument();
  expect(screen.getByText("2 alunos")).toBeInTheDocument();
  expect(screen.queryByText("Ana")).not.toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("Mostrar nomes"));
  expect(screen.getByText("Ana")).toBeInTheDocument();

  await userEvent.selectOptions(screen.getByLabelText("Aula"), "2");
  expect(screen.getByText("O freio segura.")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Devolutiva para Ana"), "Boa imagem!");
  await userEvent.click(screen.getByRole("button", { name: "Enviar devolutiva" }));
  await waitFor(() =>
    expect(sent.at(-1)).toMatchObject({
      path: "/logistica/2/com-suas-palavras/feedback/1", body: { body: "Boa imagem!" },
    }),
  );
});

describe("percursos", () => {
  const tab = (name: string | RegExp) => screen.findByRole("tab", { name });

  it("abre onde há o que fazer e deixa escolher outro", async () => {
    released = { logistica: 1, decaimento: 1 };
    responses = [done("previsao"), done("previsao", 1, "decaimento")];
    open(student);
    expect(await tab("Decaimento")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Continuar a aula 1" })).toBeInTheDocument();
    expect(await tab("Massa e mola (fechado)")).toBeInTheDocument();
    await userEvent.click(await tab("Equação logística"));
    expect(screen.getByRole("heading", { name: "Do problema à equação logística" })).toBeInTheDocument();
    expect(screen.getByText("1 de 6 etapas")).toBeInTheDocument();
  });

  it("sem aula aberta, o aluno só vê do que o percurso trata", async () => {
    open(student);
    await userEvent.click(await tab("Massa e mola (fechado)"));
    expect(screen.getByText(/Como saber a massa de quem flutua/)).toBeInTheDocument();
    expect(screen.getAllByText("O professor ainda não abriu")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /a aula/ })).not.toBeInTheDocument();
  });

  it("o professor abre cada um no próprio ritmo", async () => {
    open(teacher);
    await userEvent.click(await tab("Massa e mola (fechado)"));
    await userEvent.click(screen.getByRole("button", { name: "Abrir para a turma" }));
    expect(sent).toEqual([{ path: "/release", body: { path: "massa-mola", released: 1 } }]);
    expect(await tab("Massa e mola")).toHaveAttribute("aria-selected", "true");
    expect(await tab("Decaimento (fechado)")).toBeInTheDocument();
    await userEvent.click(await tab("Equação logística"));
    await userEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(sent.at(-1)?.body).toEqual({ path: "logistica", released: 0 });
    expect(await tab("Massa e mola")).toBeInTheDocument();
  });

  it("continua no percurso da aula que terminou, mesmo sem nada mais a fazer nele", async () => {
    released = { logistica: 1, decaimento: 1 };
    const ids = (DECAY.lessons[0]?.steps ?? []).map(({ id }) => id);
    responses = ids.slice(0, -1).map((id) => done(id, 1, "decaimento"));
    open(student);
    await userEvent.click(await screen.findByRole("button", { name: "Continuar a aula 1" }));
    await userEvent.type(screen.getByRole("textbox"), "Some uma parte do que resta.");
    await userEvent.click(screen.getByRole("button", { name: "Enviar resposta" }));
    await userEvent.click(screen.getByRole("button", { name: "Todas as aulas" }));
    expect(await tab("Decaimento")).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Rever a aula 1" })).toBeInTheDocument();
  });

  it("desenha a previsão também abaixo do zero, quando o que se mede pode ser negativo", async () => {
    released = { "massa-mola": 1 };
    open(student);
    await userEvent.click(await screen.findByRole("button", { name: "Começar a aula 1" }));
    const area = screen.getByRole("img", { name: /desenhar/ });
    vi.spyOn(area, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 640, 340));
    // Da base do gráfico, em -15 cm, até o topo, em 15.
    fireEvent.pointerDown(area, { pointerId: 1, clientX: 58, clientY: 294 });
    fireEvent.pointerMove(area, { pointerId: 1, clientX: 624, clientY: 16 });
    fireEvent.pointerUp(area, { pointerId: 1 });
    const [first] = area.querySelector("polyline")?.getAttribute("points")?.split(" ") ?? [];
    expect(first).toBe("58.0,294.0");
    await userEvent.click(screen.getByRole("button", { name: "Guardar previsão" }));
    const { points } = sent[0]?.body.answer as { points: number[] };
    expect([points[0], points[20], points[40]]).toEqual([-15, 0, 15]);
  });

  it("a previsão volta na aula do próprio percurso", async () => {
    const flat = (height: number) => ({ points: EMPTY_DRAWING.map(() => height) });
    released = { logistica: 1, decaimento: 2 };
    const [first, second] = DECAY.lessons;
    responses = [
      { ...done("previsao"), answer: flat(10) },
      ...(first?.steps ?? []).map(({ id }) => done(id, 1, "decaimento")),
      ...(second?.steps ?? []).slice(0, 5).map(({ id }) => done(id, 2, "decaimento")),
    ].map((r) => (r.path === "decaimento" && r.step === "previsao" ? { ...r, answer: flat(60) } : r));
    open(student);
    await userEvent.click(await screen.findByRole("button", { name: "Continuar a aula 2" }));
    const chart = screen.getByRole("img", { name: "Sua previsão e o modelo do decaimento" });
    const [own] = chart.querySelectorAll("polyline");
    // 60 de 120 é o meio da altura do gráfico.
    const heights = new Set(own?.getAttribute("points")?.split(" ").map((p) => p.split(",")[1]));
    expect([...heights]).toEqual(["155.0"]);
  });
});

describe("experimentos novos", () => {
  /** Abre a primeira etapa de experimento da aula, com as anteriores feitas. */
  async function experiment(path: PathId, lesson: number, before: string[]) {
    released = { [path]: lesson };
    responses = before.map((step) => done(step, lesson, path));
    open(student);
    if (lesson > 1) {
      await userEvent.click(await screen.findByRole("button", { name: `Continuar a aula ${lesson}` }));
      return;
    }
    await userEvent.click(await screen.findByRole("button", { name: "Continuar a aula 1" }));
  }

  it("lança os dados até restarem menos de 20", async () => {
    let calls = 0;
    // Um dado sim, um não: sai metade a cada vez.
    vi.spyOn(Math, "random").mockImplementation(() => (calls++ % 2 === 0 ? 0.1 : 0.9));
    await experiment("decaimento", 1, ["previsao"]);
    expect(screen.queryByRole("button", { name: "Terminei" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Lançar os 100 dados" }));
    expect(screen.getByText("Saíram 50 de 100, ou 50%. Restam 50.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Lançar os 50 dados" }));
    await userEvent.click(screen.getByRole("button", { name: "Lançar os 25 dados" }));
    await userEvent.click(screen.getByRole("button", { name: "Terminei" }));
    expect(sent.at(-1)).toMatchObject({
      path: "/decaimento/1/dados",
      body: { answer: { left: [100, 50, 25, 12] }, correct: true, finished: true },
    });
    expect(screen.getByText(/Em 3 lançamentos, sobraram 12\. Se saísse sempre 1\/6, sobrariam 58/)).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("aceita só o amortecimento crítico", async () => {
    await experiment("massa-mola", 3, ["novo-termo"]);
    const ideal = screen.getByRole("button", { name: "Este é o ideal" });
    const slider = screen.getByRole("slider", { name: "b, amortecimento" });
    await userEvent.click(ideal);
    expect(screen.getByText("A roda ainda passa do ponto. Aumente.")).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "12000" } });
    expect(screen.getByText("A roda volta sem passar do ponto, em 1,15 s.")).toBeInTheDocument();
    await userEvent.click(ideal);
    expect(screen.getByText(/dá para chegar antes/)).toBeInTheDocument();
    fireEvent.change(slider, { target: { value: "6000" } });
    await userEvent.click(ideal);
    expect(sent.at(-1)?.body).toMatchObject({ answer: { b: 6000 }, correct: true, label: "b = 6.000" });

    // Depois de resolvido, dá para voltar e comparar, com o mesmo retorno.
    expect(screen.queryByRole("slider")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Experimentar de novo" }));
    expect(screen.getByText("A roda passa 5,9 cm do ponto.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Este é o ideal" }));
    expect(screen.getByText("A roda ainda passa do ponto. Aumente.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fechar o experimento" }));
    expect(screen.getByText(/amortecimento crítico/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeInTheDocument();
  });

  it("o professor vê os lançamentos de todos juntos", async () => {
    released = { decaimento: 1 };
    const thrown = (user_id: string, left: number[]): StudentResponse => ({
      ...done("dados", 1, "decaimento"), user_id, wrong_answers: [], answer: { left },
    });
    overview = {
      students: [{ id: "1", name: "Ana" }, { id: "2", name: "Bruno" }],
      responses: [thrown("1", [100, 80, 60]), thrown("2", [100, 90])],
    };
    open(teacher);
    await userEvent.click(await screen.findByRole("button", { name: /como a turma está pensando/ }));
    const wall = await screen.findByRole("img", { name: "Lançamentos da turma: 2" });
    // Duas linhas de alunos, a média e o que se espera.
    expect(wall.querySelectorAll("polyline")).toHaveLength(4);
    expect(screen.getByText("Média da turma")).toBeInTheDocument();
    expect(screen.queryByText("Lançamentos 1")).not.toBeInTheDocument();
  });
});
