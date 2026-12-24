import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { beforeSignOut, signOut } from "../api/account";
import { ReadOnly } from "../classroom/readOnly";
import { ToastRegion } from "../ui/toast";
import { sendLeftovers } from "./draft";
import { DraftGate, DraftLabel, DraftNotice, type OpenDraft, useDraft } from "./DraftGate";
import { FakeDrafts } from "./fakeDrafts";

interface Work {
  text: string;
}
const START: Work = { text: "" };
const restore = (value: unknown): Work | null =>
  typeof value === "object" && value !== null && "text" in value
    ? { text: String(value.text) }
    : null;

/** Um Estúdio com um campo só. */
function Desk({ draft: open }: { draft: OpenDraft<Work> }) {
  const [text, setText] = useState(open.opened.work.text);
  const draft = useDraft(open, { text });
  return (
    <>
      <input aria-label="Trabalho" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" onClick={draft.finish}>
        Publicar
      </button>
      <DraftLabel draft={draft} />
      <DraftNotice draft={draft} />
    </>
  );
}

let server: FakeDrafts;
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-24T12:00:00Z") });
  localStorage.clear();
  server = new FakeDrafts();
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    if (input.endsWith("/auth/logout")) return new Response(null, { status: 204 });
    const answer = server.answer(input, init);
    if (!answer) throw new Error(`Rota não simulada: ${input}`);
    return answer;
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));
async function open(slot = "livre", archived = false) {
  const view = render(
    <ReadOnly value={archived}>
      <DraftGate place={{ userId: "u", classroomId: "c", slot }} start={START} restore={restore}>
        {(draft) => <Desk draft={draft} />}
      </DraftGate>
      <ToastRegion />
    </ReadOnly>,
  );
  await wait(0);
  return view;
}
const field = () => screen.getByLabelText("Trabalho");
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const click = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await wait(0);
};
const copies = () => Object.keys(localStorage).filter((key) => key.startsWith("verhulst.draft."));

it("continua em outro computador e não deixa cópia neste", async () => {
  const lab = await open();
  expect(screen.queryByText(/Rascunho/)).not.toBeInTheDocument();
  type("Separei as variáveis.");
  await wait(1_000);
  expect(copies()).toHaveLength(1);
  expect(screen.getByText("Salvando rascunho…")).toBeInTheDocument();
  await wait(500);
  expect(screen.getByText("Rascunho salvo")).toBeInTheDocument();
  expect(server.work("livre")).toEqual({ text: "Separei as variáveis." });
  await wait(500);
  expect(copies()).toEqual([]);
  lab.unmount();

  localStorage.clear();
  await open();
  expect(field()).toHaveValue("Separei as variáveis.");
  // Só abrir não grava nada.
  await wait(5_000);
  expect(server.saves).toHaveLength(1);
});

it("ao sair da tela antes do tempo, a última frase chega ao servidor", async () => {
  const view = await open();
  type("Última frase.");
  view.unmount();
  await wait(0);
  expect(server.work("livre")).toEqual({ text: "Última frase." });
  expect(copies()).toEqual([]);
});

it("sem rede, a cópia deste navegador serve de reserva", async () => {
  server.write("livre", { text: "Do servidor." });
  const view = await open();
  server.network = "offline";
  type("Sem rede.");
  await wait(1_500);
  expect(screen.getByText("Sem conexão: guardado neste navegador")).toBeInTheDocument();
  view.unmount();
  await wait(0);

  await open();
  expect(field()).toHaveValue("Sem rede.");
  server.network = "ok";
  await wait(5_000);
  expect(server.work("livre")).toEqual({ text: "Sem rede." });
  expect(screen.getByText("Rascunho salvo")).toBeInTheDocument();
  await wait(500);
  expect(copies()).toEqual([]);
});

it("não vê conflito na própria gravação, se só a resposta se perdeu", async () => {
  await open();
  server.network = "sem resposta";
  type("Um.");
  await wait(1_500);
  type("Um. Dois.");
  await wait(5_000);
  expect(server.work("livre")).toEqual({ text: "Um. Dois." });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

describe("se o trabalho mudou em outro aparelho", () => {
  beforeEach(async () => {
    server.write("livre", { text: "Antes." });
    await open();
    server.write("livre", { text: "Em casa." });
    type("No laboratório.");
    await wait(1_500);
    expect(screen.getByRole("alert")).toHaveTextContent(/mudou em outra aba ou aparelho/);
    expect(server.work("livre")).toEqual({ text: "Em casa." });
  });

  it("abre a versão de lá", async () => {
    await click("Abrir a versão de lá");
    expect(field()).toHaveValue("Em casa.");
    await wait(5_000);
    expect(server.saves).toEqual([]);
    expect(copies()).toEqual([]);
  });

  it("fica com a que está na tela", async () => {
    await click("Ficar com esta");
    expect(server.work("livre")).toEqual({ text: "No laboratório." });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    type("No laboratório. Mais.");
    await wait(1_500);
    expect(server.work("livre")).toEqual({ text: "No laboratório. Mais." });
  });

  it("publicar encerra este trabalho e não apaga o de lá", async () => {
    await click("Publicar");
    cleanup();
    await wait(5_000);
    expect(server.work("livre")).toEqual({ text: "Em casa." });
    expect(copies()).toEqual([]);
  });
});

it("publicar ou voltar ao começo apaga o rascunho", async () => {
  await open();
  type("Pronto.");
  await wait(1_500);
  expect(server.stored.size).toBe(1);
  type("");
  await wait(1_500);
  expect(server.stored.size).toBe(0);

  type("Pronto.");
  await wait(1_500);
  type("Pronto!");
  await wait(600);
  await click("Publicar");
  cleanup();
  await wait(5_000);
  expect(server.stored.size).toBe(0);
  expect(copies()).toEqual([]);
});

it("em uma turma arquivada, mostra o rascunho e não guarda mudanças", async () => {
  server.write("livre", { text: "Do semestre passado." });
  await open("livre", true);
  expect(field()).toHaveValue("Do semestre passado.");
  type("Outra coisa.");
  await wait(5_000);
  expect(server.saves).toEqual([]);
  expect(copies()).toEqual([]);
});

it("diz por que o servidor recusou e tenta de novo depois da próxima mudança", async () => {
  await open();
  server.refusals.set("c", { status: 409, detail: "Esta turma está arquivada, só para leitura." });
  type("Um.");
  await wait(1_500);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Esta turma está arquivada, só para leitura. O rascunho está guardado neste navegador.",
  );
  server.refusals.clear();
  type("Um. Dois.");
  await wait(1_500);
  expect(server.work("livre")).toEqual({ text: "Um. Dois." });
});

describe("ao sair da conta", () => {
  let forget: () => void;
  beforeEach(() => {
    forget = beforeSignOut(() => sendLeftovers("u"));
  });
  afterEach(() => forget());
  const leave = async () => {
    void signOut();
    await wait(0);
  };
  /** Trabalho fechado sem rede: só este navegador o tem. */
  async function leaveBehind(slot: string, text: string) {
    server.network = "offline";
    const view = await open(slot);
    type(text);
    view.unmount();
    await wait(0);
    server.network = "ok";
  }

  it("envia o trabalho aberto e os que ficaram fechados", async () => {
    await leaveBehind("calor", "A barra.");
    await open();
    type("Aberto.");
    await wait(600);
    expect(copies()).toHaveLength(2);
    type("Aberto. Última frase.");
    await leave();
    expect(server.work("calor")).toEqual({ text: "A barra." });
    expect(server.work("livre")).toEqual({ text: "Aberto. Última frase." });
    // Um pedido por trabalho.
    expect(server.saves.toSorted()).toEqual(["c/calor", "c/livre"]);
    cleanup();
    expect(copies()).toEqual([]);
  });

  it("guarda o que o servidor não confirmou, e só apaga o que não cabe mais em turma nenhuma", async () => {
    await leaveBehind("calor", "A barra.");
    server.network = "offline";
    await leave();
    expect(copies()).toHaveLength(1);
    server.network = "ok";
    server.refusals.set("c", { status: 403, detail: "Você não participa desta turma." });
    await leave();
    expect(copies()).toEqual([]);
  });

  it("não sobrescreve o que mudou em outro aparelho", async () => {
    await leaveBehind("calor", "A barra.");
    server.write("calor", { text: "Em casa." });
    await leave();
    expect(server.work("calor")).toEqual({ text: "Em casa." });
    expect(copies()).toHaveLength(1);
  });

  it("aproveita os rascunhos de quando eles só ficavam no navegador", async () => {
    localStorage.setItem("verhulst.draft.u.c.livre", JSON.stringify({ text: "Antigo." }));
    localStorage.setItem("verhulst.field.u.c.calor", JSON.stringify({ text: "Barra antiga." }));
    const view = await open();
    expect(field()).toHaveValue("Antigo.");
    await wait(1_500);
    expect(server.work("livre")).toEqual({ text: "Antigo." });
    view.unmount();
    await leave();
    expect(server.work("calor")).toEqual({ text: "Barra antiga." });
    expect(Object.keys(localStorage)).toEqual([]);
  });
});
