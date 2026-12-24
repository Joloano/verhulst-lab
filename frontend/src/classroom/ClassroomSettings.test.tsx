import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom } from "../api/classrooms";
import { ToastRegion } from "../ui/toast";
import { ClassroomSettings } from "./ClassroomSettings";

const classroom: Classroom = {
  id: "c",
  title: "EDO I",
  description: "Noturno",
  invite_code: "EDO-7K2M",
  archived_at: null,
  professor: { id: "p", name: "Helena", role: "PROFESSOR" },
};
const changed = vi.fn();
const deleted = vi.fn();
let calls: { key: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  vi.clearAllMocks();
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${input.replace("/api/v1", "")}`;
    calls.push({ key, body: init.body ? JSON.parse(String(init.body)) : null });
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json({ ...classroom, invite_code: "EDO-9XYZ" });
  });
});

const show = (overrides: Partial<Classroom> = {}) =>
  render(
    <>
      <ClassroomSettings
        classroom={{ ...classroom, ...overrides }}
        onChanged={changed}
        onDeleted={deleted}
      />
      <ToastRegion />
    </>,
  );
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

it("troca o código em um clique, com o efeito explicado ao lado", async () => {
  show();
  expect(screen.getByText(/o código antigo deixa de funcionar/)).toBeInTheDocument();
  await press("Trocar código");
  expect(calls).toEqual([{ key: "POST /classrooms/c/invite-code", body: null }]);
  expect(await screen.findByText(/O novo código é EDO-9XYZ/)).toBeInTheDocument();
  expect(changed).toHaveBeenCalledOnce();
});

it("edita o nome e a descrição, já preenchidos", async () => {
  show();
  await press("Editar nome e descrição");
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByLabelText("Descrição (opcional)")).toHaveValue("Noturno");
  const title = dialog.getByLabelText("Nome da turma");
  await userEvent.clear(title);
  await userEvent.type(title, "EDO I, 2027");
  await userEvent.click(dialog.getByRole("button", { name: "Salvar alterações" }));
  expect(calls[0]).toEqual({
    key: "PATCH /classrooms/c",
    body: { title: "EDO I, 2027", description: "Noturno" },
  });
  expect(changed).toHaveBeenCalledOnce();
});

it("excluir explica o que se perde e oferece só arquivar", async () => {
  show();
  await press("Excluir turma");
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent(/exercícios, rodadas, soluções.*Não dá para desfazer/);
  expect(dialog).toHaveTextContent(/cadernos de pesquisa continuam com quem os escreveu/);
  await userEvent.click(within(dialog).getByRole("button", { name: "Só arquivar" }));
  await userEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Arquivar turma" }),
  );
  expect(calls).toEqual([{ key: "PATCH /classrooms/c", body: { archived: true } }]);
  expect(deleted).not.toHaveBeenCalled();
});

it("arquivada, pode ser reaberta ou excluída, e o código some", async () => {
  show({ archived_at: "2026-12-20T12:00:00Z" });
  expect(screen.queryByText("EDO-7K2M")).not.toBeInTheDocument();
  await press("Reabrir turma");
  expect(calls[0]).toEqual({ key: "PATCH /classrooms/c", body: { archived: false } });
  await press("Excluir turma");
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByRole("button", { name: "Só arquivar" })).not.toBeInTheDocument();
  await userEvent.click(dialog.getByRole("button", { name: "Excluir turma" }));
  expect(calls[1]?.key).toBe("DELETE /classrooms/c");
  expect(deleted).toHaveBeenCalledOnce();
});
