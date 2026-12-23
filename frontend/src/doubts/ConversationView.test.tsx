import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { User } from "../api/classrooms";
import type { Message } from "../api/conversations";
import { ConversationView } from "./ConversationView";

vi.mock("../writing/RichText", () => ({
  RichText: (props: { label: string; onChange: (v: string) => void }) => (
    <textarea aria-label={props.label} onChange={(event) => props.onChange(event.target.value)} />
  ),
}));

const ana = { id: "s", name: "Ana", role: "STUDENT" } as User;
const PAGE = 50;

/** Servidor de mentira, com o próprio relógio: cada mensagem ou leitura avança um segundo. */
let messages: Message[];
let clock: number;
let requests: string[];
let isUp: boolean;
const now = () => new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString();
function write(author: "s" | "p", body: string): Message {
  clock += 1;
  const message = { id: `m${clock}`, author_id: author, body, created_at: now(), read_at: null };
  messages.push(message);
  return message;
}
function readBy(reader: "s" | "p") {
  clock += 1;
  messages = messages.map((m) =>
    m.author_id !== reader && m.read_at === null ? { ...m, read_at: now() } : m,
  );
}

const scrollToEnd = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  messages = [];
  clock = 0;
  requests = [];
  isUp = true;
  scrollToEnd.mockReset();
  Element.prototype.scrollIntoView = scrollToEnd;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, "http://t");
    const path = url.pathname.replace("/api/v1/classrooms/c/conversations/s", "");
    requests.push(`${init.method ?? "GET"} ${path || "/"}${url.search && "?…"}`);
    if (!isUp) throw new TypeError("sem rede");
    if (path === "/read") {
      readBy("s");
      return new Response(null, { status: 204 });
    }
    if (init.method === "POST") {
      const { body } = JSON.parse(String(init.body)) as { body: string };
      return Response.json(write("s", body), { status: 201 });
    }
    if (path === "/changes") {
      const since = url.searchParams.get("since") ?? "";
      const items = messages.filter((m) => m.created_at > since || (m.read_at ?? "") > since);
      return Response.json({ items, as_of: now() });
    }
    const before = messages.findIndex((m) => m.id === url.searchParams.get("before"));
    const end = before === -1 ? messages.length : before;
    const start = Math.max(0, end - PAGE);
    return Response.json({ items: messages.slice(start, end), has_earlier: start > 0, as_of: now() });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));
async function open() {
  render(
    <ConversationView user={ana} classroomId="c" studentId="s" peer="Helena" onChanged={vi.fn()} />,
  );
  await wait(0);
}
const shown = () => screen.queryAllByRole("listitem").map((item) => item.lastElementChild?.lastElementChild?.textContent);
const click = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await wait(0);
};

it("volta até a primeira mensagem de uma conversa longa, sem descer a tela", async () => {
  for (let i = 0; i < 230; i += 1) write(i % 2 ? "s" : "p", `mensagem ${i}`);
  readBy("s");
  await open();
  expect(shown()).toEqual(messages.slice(-50).map((m) => m.body));
  expect(scrollToEnd).toHaveBeenCalledOnce();

  for (let page = 0; page < 4; page += 1) await click("Ver mensagens anteriores");
  expect(shown()).toEqual(messages.map((m) => m.body));
  expect(screen.queryByRole("button", { name: "Ver mensagens anteriores" })).not.toBeInTheDocument();
  expect(scrollToEnd).toHaveBeenCalledOnce();
  expect(screen.getByRole("log")).toHaveFocus();
});

it("depois de abrir, pede só o que mudou e desce até a mensagem nova", async () => {
  for (let i = 0; i < 230; i += 1) write("s", `mensagem ${i}`);
  await open();
  expect(requests).toEqual(["GET /"]);
  const first = shown()[0];

  // O professor lê: muda o aviso de todas as mensagens, até das que não estão na tela.
  readBy("p");
  await wait(8_000);
  expect(screen.getAllByText(/, lida$/)).toHaveLength(50);
  expect(shown()).toHaveLength(50);
  expect(shown()[0]).toBe(first);
  expect(scrollToEnd).toHaveBeenCalledOnce();

  write("p", "Resposta");
  await wait(8_000);
  expect(shown().at(-1)).toBe("Resposta");
  expect(scrollToEnd).toHaveBeenCalledTimes(2);
  expect(requests).toEqual(["GET /", "GET /changes?…", "GET /changes?…", "POST /read"]);

  fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "Obrigada" } });
  await click("Enviar");
  expect(shown().at(-1)).toBe("Obrigada");
  expect(scrollToEnd).toHaveBeenCalledTimes(3);
  expect(requests.at(-1)).toBe("POST /");
});

it("avisa a leitura de novo se o aviso não chegou, e se recupera de uma queda", async () => {
  write("p", "Oi");
  isUp = false;
  await open();
  expect(screen.getByText("Não foi possível falar com o servidor.")).toBeInTheDocument();
  isUp = true;
  await wait(8_000);
  expect(shown()).toEqual(["Oi"]);

  write("p", "Tudo bem?");
  const send = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    if (input.endsWith("/read")) throw new TypeError("sem rede");
    return send(input, init);
  });
  await wait(8_000);
  expect(messages.at(-1)?.read_at).toBeNull();
  vi.stubGlobal("fetch", send);
  await wait(8_000);
  expect(messages.at(-1)?.read_at).not.toBeNull();
});
