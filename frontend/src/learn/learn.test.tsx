import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, User } from "../api/classrooms";
import type { AnswerDraft, Overview, StepResponse, StudentResponse } from "../api/lessons";
import { Lessons } from "./Lessons";
import { completeDrawing, drawSegment, EMPTY_DRAWING, SKETCH } from "./sketch";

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
const done = (step: string, lesson = 1): StepResponse => ({
  lesson, step, answer: null, solved: true, finished: true, first_try: true,
  attempts: 1, hints_used: 0, feedback: null,
});

let released: number;
let responses: StepResponse[];
let overview: Overview;
let sent: { path: string; body: AnswerDraft }[];
let failNext: boolean;

beforeEach(() => {
  released = 1;
  responses = [];
  sent = [];
  failNext = false;
  overview = { released: 1, students: [], responses: [] };
  SVGSVGElement.prototype.setPointerCapture = vi.fn();
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const path = input.replace("/api/v1/classrooms/c/lessons", "");
    if (path === "" && !init.method) return Response.json({ released, responses });
    if (path === "/overview") return Response.json(overview);
    const body = JSON.parse(String(init.body)) as AnswerDraft;
    if (failNext) {
      failNext = false;
      return Response.json({ detail: "Sem conexão com o banco." }, { status: 503 });
    }
    sent.push({ path, body });
    if (path === "/release") return Response.json(body);
    const [, lesson = "", step = ""] = path.split("/");
    return Response.json({
      ...done(step, Number(lesson)), ...body, solved: body.correct === true,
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
  expect(points).toHaveLength(SKETCH.samples);
  expect(sent[0]?.body.correct).toBeNull();
});

it("completa o traço entre os pontos", () => {
  const drawing = drawSegment(EMPTY_DRAWING, { t: 5, y: 10 }, { t: 15, y: 30 });
  expect(drawing.filter((v) => v !== null)).toHaveLength(21);
  const full = completeDrawing(drawing);
  expect([full[0], full[20], full[40]]).toEqual([10, 20, 30]);
});

it("professor prepara, abre a aula e nada do que ele responde é registrado", async () => {
  open(teacher);
  await userEvent.click(await screen.findByRole("button", { name: "Abrir para a turma" }));
  expect(sent).toEqual([{ path: "/release", body: { released: 2 } }]);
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
    released: 3,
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
      path: "/2/com-suas-palavras/feedback/1", body: { body: "Boa imagem!" },
    }),
  );
});
