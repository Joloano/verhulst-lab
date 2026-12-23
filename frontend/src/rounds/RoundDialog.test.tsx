import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Round } from "../api/rounds";
import { RoundDialog } from "./RoundDialog";

const round: Round = {
  id: "r", title: "Rodada 1", focus: "Separáveis", deadline: "2099-01-23T12:00:00.000Z",
  is_open: true, meeting_at: null, meeting_place: "Sala 1218", exercises: [], deliveries: [],
};
let sent: Record<string, unknown>[];
/** O relógio do servidor, que pode discordar do deste computador. */
let serverNow: number;

beforeEach(() => {
  sent = [];
  serverNow = Date.now();
  vi.stubGlobal("fetch", async (_: string, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body)) as { deadline: string; closes: boolean };
    sent.push(body);
    if (!body.closes && Date.parse(body.deadline) <= serverNow) {
      return Response.json({ detail: "Este prazo já passou." }, { status: 409 });
    }
    return Response.json(round);
  });
});

const onSaved = vi.fn();
function open() {
  onSaved.mockReset();
  render(<RoundDialog classroomId="c" round={round} number={2} onClose={vi.fn()} onSaved={onSaved} />);
}
const choose = (value: string) => fireEvent.change(screen.getByLabelText("Prazo"), { target: { value } });
const click = (name: string) => userEvent.click(screen.getByRole("button", { name }));

it("escreve o prazo por extenso e aponta uma data que já passou", () => {
  open();
  choose("2099-01-23T23:59");
  const full = screen.getByRole("status");
  expect(full).toHaveTextContent(/^sexta-feira, 23 de janeiro de 2099.*23:59: faltam \d+ dias$/);
  choose("2020-01-23T23:59");
  expect(full).toHaveTextContent(/^quinta-feira, 23 de janeiro de 2020.*23:59: já passou$/);
  choose("");
  expect(full).toBeEmptyDOMElement();
});

it("pede confirmação antes de encerrar por um engano na data, e deixa corrigi-la", async () => {
  open();
  await userEvent.type(screen.getByLabelText("Nome"), " A");
  choose("2020-01-23T23:59");
  await click("Salvar alterações");
  const confirm = screen.getByRole("dialog", { name: "Encerrar rodada agora" });
  expect(confirm).toHaveTextContent(/já passou: quinta-feira, 23 de janeiro de 2020/);
  expect(confirm).toHaveTextContent(/As soluções de Rodada 1 abrem agora para toda a turma/);
  expect(onSaved).not.toHaveBeenCalled();

  await click("Corrigir o prazo");
  choose("2099-02-23T23:59");
  await click("Salvar alterações");
  expect(onSaved).toHaveBeenCalledWith("Rodada atualizada.");
  expect(sent.map(({ closes }) => closes)).toEqual([false, false]);
  expect(sent[1]).toMatchObject({ title: "Rodada 1 A", meeting_place: "Sala 1218" });
});

it("confia no relógio do servidor e só encerra com a confirmação", async () => {
  // Este computador está atrasado: para ele, o prazo ainda não chegou.
  serverNow = Date.parse("2099-06-01T00:00:00Z");
  open();
  await click("Salvar alterações");
  const confirm = within(screen.getByRole("dialog", { name: "Encerrar rodada agora" }));
  await userEvent.click(confirm.getByRole("button", { name: "Encerrar e abrir soluções" }));
  expect(onSaved).toHaveBeenCalledWith("Rodada encerrada. As soluções estão abertas.");
  expect(sent[1]).toMatchObject({ closes: true, deadline: round.deadline });
});
