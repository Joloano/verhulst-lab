import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Student } from "../api/account";
import type { Classroom } from "../api/classrooms";
import { Students } from "./Students";

const classroom: Classroom = {
  id: "c", title: "EDO", description: "", invite_code: "EDO-7K2M", archived_at: null,
  professor: { id: "p", name: "Helena", role: "PROFESSOR" },
};
const managed: Student = {
  id: "1", name: "Érica Nunes", registration: "20260010", email: null,
  managed: true, must_change_password: true,
};
const own: Student = {
  id: "2", name: "Caio", registration: "20260011", email: "caio@example.com",
  managed: false, must_change_password: false,
};

let students: Student[];
let calls: { key: string; body: unknown }[];
let createStatus: number;

beforeEach(() => {
  students = [own, managed];
  calls = [];
  createStatus = 201;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${input.replace("/api/v1/classrooms/c/students", "")}`;
    calls.push({ key, body: init.body ? JSON.parse(String(init.body)) : null });
    switch (key) {
      case "GET ":
        return Response.json(students);
      case "POST ":
        return createStatus === 201
          ? Response.json({ student: managed, temporary_password: "abcd-efgh-jkmn" }, { status: 201 })
          : Response.json({ detail: "Já existe uma conta com esta matrícula." }, { status: 409 });
      case "PATCH /1":
        return Response.json(managed);
      case "POST /1/reset-password":
        return Response.json({ temporary_password: "nova-nova-nova" });
      case "DELETE /1":
        students = [own];
        return Response.json({ account_deleted: true });
      default:
        throw new Error(`Rota não simulada: ${key}`);
    }
  });
});

it("lista, busca sem acento e só permite alterar contas criadas pelo professor", async () => {
  render(<Students classroom={classroom} />);
  const row = (await screen.findByText("Caio")).closest("li") as HTMLElement;
  expect(within(row).getByText("Conta criada pelo aluno")).toBeInTheDocument();
  expect(within(row).queryByRole("button", { name: /Editar|Nova senha/ })).toBeNull();
  expect(within(row).getByRole("button", { name: "Remover Caio" })).toBeInTheDocument();
  await userEvent.type(screen.getByRole("searchbox"), "erica");
  expect(screen.queryByText("Caio")).not.toBeInTheDocument();
  expect(screen.getByText("Érica Nunes")).toBeInTheDocument();
  await userEvent.type(screen.getByRole("searchbox"), "zzz");
  expect(screen.getByText(/Nenhum aluno encontrado/)).toBeInTheDocument();
});

it("cadastra e mostra o acesso provisório uma única vez", async () => {
  render(<Students classroom={classroom} />);
  await userEvent.click(await screen.findByRole("button", { name: "Novo aluno" }));
  await userEvent.type(screen.getByLabelText("Nome"), "Érica Nunes");
  await userEvent.type(screen.getByLabelText(/Matrícula/), "20260010");
  await userEvent.click(screen.getByRole("button", { name: "Cadastrar aluno" }));
  const dialog = await screen.findByRole("dialog", { name: "Acesso de Érica Nunes" });
  expect(within(dialog).getByText("abcd-efgh-jkmn")).toBeInTheDocument();
  expect(calls).toContainEqual({
    key: "POST ",
    body: { name: "Érica Nunes", registration: "20260010", email: "" },
  });
  await userEvent.click(within(dialog).getByRole("button", { name: "Concluir" }));
  expect(screen.queryByText("abcd-efgh-jkmn")).not.toBeInTheDocument();
});

it("mantém o formulário aberto quando a matrícula já existe", async () => {
  createStatus = 409;
  render(<Students classroom={classroom} />);
  await userEvent.click(await screen.findByRole("button", { name: "Novo aluno" }));
  await userEvent.type(screen.getByLabelText("Nome"), "X");
  await userEvent.type(screen.getByLabelText(/Matrícula/), "20260011");
  await userEvent.click(screen.getByRole("button", { name: "Cadastrar aluno" }));
  expect(await screen.findByText("Já existe uma conta com esta matrícula.")).toBeInTheDocument();
  expect(screen.getByLabelText("Nome")).toHaveValue("X");
});

it("edita, gera nova senha e remove com confirmação", async () => {
  render(<Students classroom={classroom} />);
  await userEvent.click(await screen.findByRole("button", { name: "Editar Érica Nunes" }));
  expect(screen.getByLabelText(/Matrícula/)).toHaveValue("20260010");
  await userEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  await userEvent.click(screen.getByRole("button", { name: "Nova senha para Érica Nunes" }));
  await userEvent.click(screen.getByRole("button", { name: "Gerar nova senha" }));
  expect(await screen.findByText("nova-nova-nova")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Concluir" }));

  await userEvent.click(screen.getByRole("button", { name: "Remover Érica Nunes" }));
  expect(calls.some((call) => call.key.startsWith("DELETE"))).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Remover aluno" }));
  await waitFor(() => expect(screen.queryByText("Érica Nunes")).not.toBeInTheDocument());
});
