import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, Exercise, User } from "../api/classrooms";
import { UploadDialog } from "../mural/UploadDialog";

const professor = { id: "p", name: "Helena", role: "PROFESSOR" as const };
const ana: User = {
  id: "s", name: "Ana", role: "STUDENT", email: null, registration: "20260001",
  must_change_password: false, created_by_id: null, muted_notices: [],
};
const classroom: Classroom = {
  id: "c", title: "EDO I", description: "", invite_code: "EDO-7K2M", archived_at: null, professor,
};
const problem = (id: string, title: string, is_open: boolean): Exercise => ({
  type: "EXERCISE", id, classroom_id: "c", author: professor, title, statement_md: "",
  canonical_latex: null, default_params: {}, model_hidden: false, attachments: [], created_at: "2026-12-23T12:00:00Z",
  round: { id: `r-${id}`, title: "Rodada", deadline: "2099-01-01T12:00:00Z", is_open },
});
const roundOf = (exercise: Exercise) => ({
  ...exercise.round, focus: "", meeting_at: null, meeting_place: "", exercises: [exercise], deliveries: [],
});
const open = problem("aberto", "Quando este animal morreu?", true);
const closed = problem("encerrado", "O café já dá para beber?", false);

let rounds: () => Response;
let sent: FormData | null;
const fetched: string[] = [];

beforeEach(() => {
  sent = null;
  fetched.length = 0;
  rounds = () => Response.json({ rounds: [roundOf(closed), roundOf(open)], students: [] });
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    fetched.push(input);
    if (input.endsWith("/rounds")) return rounds();
    sent = init.body as FormData;
    return Response.json({ id: "x" }, { status: 201 });
  });
});

const question = "É a solução de qual problema?";
const show = (user = ana, exercise?: Exercise) =>
  render(
    <UploadDialog user={user} classroom={classroom} exercise={exercise} onClose={vi.fn()} onSent={vi.fn()} />,
  );

async function send() {
  const page = new File(["foto"], "caderno.png", { type: "image/png" });
  await userEvent.upload(screen.getByLabelText("Arquivo"), page);
  await userEvent.click(screen.getByRole("button", { name: "Enviar" }));
}

it("com rodada aberta, exige dizer de qual problema é e mantém o sigilo", async () => {
  show();
  const select = await screen.findByLabelText(new RegExp(question));
  expect(screen.queryByRole("option", { name: closed.title })).not.toBeInTheDocument();
  expect(select).toBeInvalid();
  await userEvent.selectOptions(select, open.title);
  expect(select).toBeValid();
  expect(screen.getByText(/Os colegas só veem a sua solução depois do prazo/)).toBeInTheDocument();
  expect(screen.queryByLabelText(/Visível só para mim/)).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText(/Teoria utilizada/), "Equação separável");
  await userEvent.type(screen.getByLabelText("Título"), "Minha conta");
  await send();
  await waitFor(() => expect(sent?.get("exercise_id")).toBe("aberto"));
  expect(sent?.get("visibility")).toBe("CLASS_FEED");
});

it("o que não é de um problema segue sem vínculo, com o aviso de que a turma vê", async () => {
  show();
  await userEvent.selectOptions(await screen.findByLabelText(new RegExp(question)), "Nenhum deles");
  expect(screen.getByText("A turma vê este envio assim que ele for publicado.")).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText(/Visível só para mim/));
  await userEvent.type(screen.getByLabelText("Título"), "Minha conta");
  await send();
  await waitFor(() => expect(sent).not.toBeNull());
  expect(sent?.has("exercise_id")).toBe(false);
  expect(sent?.get("visibility")).toBe("PRIVATE");
});

it("não pergunta sem rodada aberta, com o exercício já escolhido nem ao professor", async () => {
  rounds = () => Response.json({ rounds: [roundOf(closed)], students: [] });
  const first = show();
  await waitFor(() => expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled());
  expect(screen.queryByLabelText(new RegExp(question))).not.toBeInTheDocument();
  first.unmount();

  // Com o problema escolhido, só confere se já há uma entrega.
  const second = show(ana, open);
  await waitFor(() => expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled());
  expect(screen.queryByLabelText(new RegExp(question))).not.toBeInTheDocument();
  second.unmount();

  fetched.length = 0;
  show(ana, closed).unmount();
  show({ ...ana, ...professor });
  expect(screen.getByRole("button", { name: "Enviar" })).toBeEnabled();
  expect(fetched).toEqual([]);
});

it("não envia às cegas se não conseguir consultar as rodadas", async () => {
  const working = rounds;
  rounds = () => Response.json({ detail: "Fora do ar." }, { status: 503 });
  show();
  expect(await screen.findByText("Fora do ar.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Enviar" })).toBeDisabled();
  rounds = working;
  await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
  expect(await screen.findByLabelText(new RegExp(question))).toBeInTheDocument();
});
