import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { session } from "../api/session";
import { App } from "../App";

let routes: Record<string, (body: string) => Response>;

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  session.set(null);
  routes = {
    "GET /auth/password-reset": () => Response.json({ available: true }),
    "POST /auth/logout": () => new Response(null, { status: 204 }),
  };
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${input.replace("/api/v1", "")}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Rota não simulada: ${key}`);
    return handler(String(init.body));
  });
});

const openForgot = async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("button", { name: "Esqueci minha senha" }));
};

it("pede o link e orienta quem não tem e-mail", async () => {
  routes["POST /auth/password-reset"] = (body) => {
    expect(JSON.parse(body)).toEqual({ login: "20260001" });
    return Response.json(null, { status: 202 });
  };
  await openForgot();
  await userEvent.type(await screen.findByLabelText(/SIAPE ou matrícula/), "20260001");
  await userEvent.click(screen.getByRole("button", { name: "Enviar link" }));
  expect(await screen.findByRole("heading", { name: "Confira seu e-mail" })).toBeInTheDocument();
  expect(screen.getByText(/peça a ele uma nova senha provisória/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Voltar para entrar" }));
  expect(screen.getByRole("button", { name: "Entrar" })).toBeInTheDocument();
});

it("sem envio de e-mail, só mostra a quem recorrer", async () => {
  routes["GET /auth/password-reset"] = () => Response.json({ available: false });
  await openForgot();
  expect(await screen.findByText(/não está ativado/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Enviar link" })).not.toBeInTheDocument();
  expect(screen.getByText(/quem administra o sistema/)).toBeInTheDocument();
});

it("troca a senha pelo link, tira o token do endereço e volta ao login", async () => {
  window.history.replaceState(null, "", "/#redefinir=abc-123");
  let attempts = 0;
  routes["POST /auth/password-reset/confirm"] = (body) => {
    expect(JSON.parse(body)).toEqual({ token: "abc-123", new_password: "vento-lua-mar" });
    attempts += 1;
    return attempts === 1
      ? Response.json({ detail: "Este link expirou ou já foi usado." }, { status: 422 })
      : new Response(null, { status: 204 });
  };
  render(<App />);
  expect(window.location.hash).toBe("");
  await userEvent.type(screen.getByLabelText(/Nova senha/), "vento-lua-mar");
  await userEvent.click(screen.getByRole("button", { name: "Salvar nova senha" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Este link expirou");
  await userEvent.click(screen.getByRole("button", { name: "Salvar nova senha" }));
  expect(await screen.findByText("Senha trocada. Entre com a nova.")).toBeInTheDocument();
  expect(session.get()).toBeNull();
});

it("reconhece o link colado em uma aba já aberta", async () => {
  render(<App />);
  act(() => {
    window.location.hash = "#redefinir=abc";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(await screen.findByRole("heading", { name: "Escolha uma nova senha" })).toBeVisible();
});
