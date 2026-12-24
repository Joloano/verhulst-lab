import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { User } from "../api/classrooms";
import { AccountDialog } from "./AccountDialog";

const user: User = {
  id: "s",
  name: "Ana",
  role: "STUDENT",
  registration: "20260001",
  email: "ana@example.com",
  must_change_password: false,
  created_by_id: null,
  muted_notices: ["deadline"],
};
const updated = vi.fn();
let available: boolean;
let sent: unknown;

beforeEach(() => {
  available = true;
  sent = null;
  updated.mockReset();
  vi.stubGlobal("fetch", async (_: string, init: RequestInit = {}) => {
    if (init.method !== "PUT") return Response.json({ available });
    sent = JSON.parse(String(init.body));
    return Response.json(user);
  });
});

async function open(person: User) {
  render(<AccountDialog user={person} onClose={vi.fn()} onUpdated={updated} />);
  await userEvent.click(screen.getByRole("tab", { name: "Avisos" }));
}

it("mostra o que a pessoa recebe e guarda a escolha", async () => {
  await open(user);
  expect(await screen.findByText("ana@example.com")).toBeInTheDocument();
  expect(screen.getByRole("checkbox", { name: /Nova rodada/ })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: /Prazo perto do fim/ })).not.toBeChecked();
  await userEvent.click(screen.getByRole("checkbox", { name: /Prazo perto do fim/ }));
  await userEvent.click(screen.getByRole("checkbox", { name: /Dúvida respondida/ }));
  await userEvent.click(screen.getByRole("button", { name: "Salvar avisos" }));
  expect(sent).toEqual({ muted: ["reply"] });
  expect(updated).toHaveBeenCalledOnce();
});

it("sem e-mail, explica como receber e que nada deixa de funcionar", async () => {
  await open({ ...user, email: null });
  expect(
    await screen.findByText(/cadastre um e-mail em Meus dados.*tudo funciona/),
  ).toBeInTheDocument();
});

it("diz quando o sistema não envia e-mails", async () => {
  available = false;
  await open(user);
  expect(await screen.findByText(/Este sistema não envia e-mails/)).toBeInTheDocument();
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});

it("os avisos são só para alunos", () => {
  render(
    <AccountDialog user={{ ...user, role: "PROFESSOR" }} onClose={vi.fn()} onUpdated={updated} />,
  );
  expect(screen.queryByRole("tab", { name: "Avisos" })).not.toBeInTheDocument();
});
