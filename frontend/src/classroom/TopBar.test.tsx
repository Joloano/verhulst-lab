import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { Classroom, User } from "../api/classrooms";
import { TopBar } from "./TopBar";

const student = { id: "s", name: "Ana", role: "STUDENT" } as User;
const classroom = {
  id: "c", title: "EDO I", invite_code: "EDO-7K2M", archived_at: null, professor: { id: "p" },
} as Classroom;

function renderBar(room: Classroom | null) {
  const actions = { onAddClassroom: vi.fn(), onAccount: vi.fn(), onHelp: vi.fn() };
  render(
    <TopBar
      user={student}
      classrooms={room ? [room] : []}
      classroom={room}
      section="aulas"
      unread={0}
      feedbacks={0}
      onSection={vi.fn()}
      onClassroom={vi.fn()}
      onHome={vi.fn()}
      {...actions}
    />,
  );
  return actions;
}

async function openMore() {
  await userEvent.click(screen.getByRole("button", { name: "Mais" }));
  return within(screen.getByRole("dialog", { name: "Mais opções" }));
}

it("em tela estreita, Mais abre por extenso o que não cabe na barra, e fecha ao escolher", async () => {
  const { onAddClassroom, onAccount, onHelp } = renderBar(classroom);
  const options = [
    ["Entrar em turma", onAddClassroom],
    ["Minha conta", onAccount],
    ["Ajuda", onHelp],
  ] as const;
  for (const [name, action] of options) {
    const more = await openMore();
    expect(more.getByRole("button", { name: /EDO-7K2M$/ })).toBeInTheDocument();
    expect(more.getByRole("button", { name: "Sair" })).toBeInTheDocument();
    await userEvent.click(more.getByRole("button", { name }));
    expect(action).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  }
});

it.each([
  ["arquivada", { ...classroom, archived_at: "2026-12-20T12:00:00Z" }],
  ["que não existe", null],
])("não oferece o código de uma turma %s", async (_, room) => {
  renderBar(room);
  const more = await openMore();
  expect(more.queryByText("Código da turma")).not.toBeInTheDocument();
});
