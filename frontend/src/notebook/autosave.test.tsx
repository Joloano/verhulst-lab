import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { signOut } from "../api/account";
import type { User } from "../api/classrooms";
import type { Notebook } from "../api/notebooks";
import { ToastRegion } from "../ui/toast";
import { NotebookEditor } from "./NotebookEditor";
import { copyKeys, SECTION_LIMIT } from "./work";

vi.mock("../writing/RichText", () => ({
  RichText: (props: { initial: string; label: string; onChange: (v: string) => void }) => (
    <textarea
      aria-label={props.label}
      defaultValue={props.initial}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

const user = { id: "s", name: "Ana", role: "STUDENT" } as User;
const original: Notebook = {
  id: "n", title: "Datação", author: user, classroom: { id: "c", title: "EDO I" }, shared: false,
  feedback: "", updated_at: "v0", figure_titles: {},
  feedback_at: null, feedback_unread: false, changed_since_feedback: false,
  content: {
    authors: [], advisors: [], sections: { introduction: "Começo." }, references: [], figures: [],
  },
};

/** Servidor de mentira: guarda os cadernos e confere a versão, como o de verdade. */
let stored: Record<string, Notebook>;
/** "sem resposta" grava e perde a resposta, uma vez; "parada" nunca responde. */
let network: "ok" | "offline" | "sem resposta" | "parada";
let requests: string[];
/** Turmas em que o servidor deixa começar cadernos. */
let classrooms: string[];

function write(id: string, body: Partial<Notebook>): Notebook {
  const before = stored[id] ?? original;
  const next = { ...before, ...body, id, updated_at: `${before.updated_at}+` };
  stored[id] = next;
  return next;
}
const writeElsewhere = (introduction: string) =>
  write("n", { content: { ...original.content, sections: { introduction } } });

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  stored = { n: original };
  network = "ok";
  requests = [];
  classrooms = ["c"];
  // O relógio de mentira não alcança o do navegador.
  vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds) => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("", "TimeoutError")), milliseconds);
    return controller.signal;
  });
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const path = input.replace("/api/v1", "");
    const id = path.split("/")[2] ?? "";
    requests.push(`${init.method ?? "GET"} ${path}`);
    if (network === "offline") throw new TypeError("sem rede");
    if (network === "parada") {
      return new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    }
    if (init.method === "DELETE" || path === "/auth/logout") return new Response(null, { status: 204 });
    if (init.method === "POST") {
      const sent = JSON.parse(String(init.body)) as { title: string; classroom_id: string | null };
      if (sent.classroom_id && !classrooms.includes(sent.classroom_id)) {
        return Response.json({ detail: "Você não participa desta turma." }, { status: 403 });
      }
      const content = { authors: [], advisors: [], sections: {}, references: [], figures: [] };
      const classroom = sent.classroom_id ? original.classroom : null;
      return Response.json(write("novo", { title: sent.title, content, classroom }), { status: 201 });
    }
    if (init.method !== "PUT") return Response.json(stored[id]);
    const { base, ...body } = JSON.parse(String(init.body)) as Notebook & { base: string };
    if (base !== stored[id]?.updated_at) {
      return Response.json({ detail: "Alterado em outra aba." }, { status: 409 });
    }
    if (Object.values(body.content.sections).some((text) => text.length > SECTION_LIMIT)) {
      return Response.json({ detail: [] }, { status: 422 });
    }
    const saved = write(id, body);
    if (network === "sem resposta") {
      network = "ok";
      throw new TypeError("a conexão caiu depois de gravar");
    }
    return Response.json(saved);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const onOpen = vi.fn();
const onBack = vi.fn();
function open() {
  onOpen.mockReset();
  onBack.mockReset();
  return render(
    <>
      <NotebookEditor user={user} initial={stored["n"] ?? original} onBack={onBack} onOpen={onOpen} />
      <ToastRegion />
    </>,
  );
}
const wait = (milliseconds: number) => act(() => vi.advanceTimersByTimeAsync(milliseconds));

/** Fecha a aba de repente: nada mais roda nela, e só resta o que já estava no navegador. */
async function kill(view: ReturnType<typeof open>) {
  window.dispatchEvent(new Event("pagehide"));
  const left = Object.entries({ ...localStorage });
  const before = network;
  network = "offline";
  view.unmount();
  await wait(0);
  network = before;
  localStorage.clear();
  for (const [key, value] of left) localStorage.setItem(key, value);
}

type Scope = Pick<typeof screen, "getByRole">;
const field = (scope: Scope = screen) => scope.getByRole("textbox", { name: "Introdução" });
const type = (text: string, scope?: Scope) =>
  fireEvent.change(field(scope), { target: { value: text } });
const click = async (name: string | RegExp, scope: Scope = screen) => {
  fireEvent.click(scope.getByRole("button", { name }));
  await wait(0);
};
const introduction = (id = "n") => stored[id]?.content.sections.introduction;
const puts = () => requests.filter((request) => request.startsWith("PUT")).length;
const copies = () => copyKeys("s", "n");

describe("com a rede ruim", () => {
  it("tenta de novo sozinho, com espera crescente, e na hora em que a conexão volta", async () => {
    open();
    network = "offline";
    type("Um.");
    await wait(1_500);
    expect(screen.getByText("Sem conexão")).toBeInTheDocument();
    expect(screen.getByText(/O texto está guardado neste navegador/)).toBeInTheDocument();
    expect(copies()).toHaveLength(1);
    await wait(5_000);
    expect(puts()).toBe(2);
    await wait(5_000);
    expect(puts()).toBe(2);
    await wait(5_000);
    expect(puts()).toBe(3);

    network = "ok";
    window.dispatchEvent(new Event("online"));
    await wait(0);
    expect(screen.getByText("Salvo")).toBeInTheDocument();
    expect(introduction()).toBe("Um.");
    expect(copies()).toEqual([]);
  });

  it("não vê conflito na própria gravação, se só a resposta se perdeu", async () => {
    open();
    network = "sem resposta";
    type("Um.");
    await wait(1_500);
    expect(introduction()).toBe("Um.");
    expect(screen.getByText("Sem conexão")).toBeInTheDocument();
    type("Um. Dois.");
    await wait(5_000);
    expect(screen.getByText("Salvo")).toBeInTheDocument();
    expect(introduction()).toBe("Um. Dois.");
  });

  it("desiste de uma gravação que não termina e tenta de novo", async () => {
    open();
    network = "parada";
    type("Um.");
    await wait(1_500);
    expect(screen.getByText("Salvando…")).toBeInTheDocument();
    await wait(20_000);
    expect(screen.getByText("Sem conexão")).toBeInTheDocument();
    network = "ok";
    await wait(5_000);
    expect(introduction()).toBe("Um.");
  });

  it("continua salvando depois que a mudança pendente é desfeita", async () => {
    open();
    network = "offline";
    type("Um.");
    await wait(1_500);
    type("Começo.");
    await wait(5_000);
    expect(screen.getByText("Salvo")).toBeInTheDocument();
    network = "ok";
    type("Dois.");
    await wait(1_500);
    expect(introduction()).toBe("Dois.");
  });

  it("avisa antes de fechar a página, só enquanto há texto por salvar", async () => {
    const leaves = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    open();
    expect(leaves()).toBe(true);
    type("Um.");
    expect(leaves()).toBe(false);
    await wait(1_500);
    expect(leaves()).toBe(true);
  });

  it("ao voltar para a lista, espera salvar e explica se não conseguir", async () => {
    open();
    type("Um.");
    await click("Cadernos");
    expect(introduction()).toBe("Um.");
    expect(onBack).toHaveBeenCalledOnce();

    network = "offline";
    type("Dois.");
    onBack.mockReset();
    await click("Cadernos");
    expect(onBack).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "O texto ainda não foi salvo" })).toBeInTheDocument();
    await click("Sair mesmo assim");
    expect(onBack).toHaveBeenCalledOnce();
  });
});

describe("ao sair da conta", () => {
  it("salva a última frase antes de a sessão terminar", async () => {
    open();
    type("Última frase.");
    void signOut();
    await wait(0);
    expect(introduction()).toBe("Última frase.");
    expect(requests).toEqual(["PUT /notebooks/n", "POST /auth/logout"]);
  });

  it("não prende a pessoa a uma rede parada", async () => {
    open();
    network = "parada";
    type("Última frase.");
    const left = vi.fn();
    void signOut().then(left);
    await wait(10_000);
    expect(left).toHaveBeenCalledOnce();
    expect(copies()).toHaveLength(1);
  });
});

describe("ao reabrir", () => {
  it("recupera o que não chegou ao servidor e o salva", async () => {
    const first = open();
    type("Escrito sem rede.");
    await kill(first);
    expect(introduction()).toBe("Começo.");

    open();
    expect(field()).toHaveValue("Escrito sem rede.");
    expect(screen.getByText(/Recuperamos mudanças/)).toBeInTheDocument();
    await wait(1_500);
    expect(introduction()).toBe("Escrito sem rede.");

    // Mesmo depois de salva, a recuperação pode ser desfeita.
    await click("Voltar à versão salva");
    expect(field()).toHaveValue("Começo.");
    await wait(1_500);
    expect(introduction()).toBe("Começo.");
    expect(screen.queryByText(/Recuperamos mudanças/)).not.toBeInTheDocument();
  });

  it("não vê conflito com o texto que ele mesmo enviou antes de fechar", async () => {
    const first = open();
    network = "sem resposta";
    type("Um.");
    await wait(1_500);
    type("Um. Dois.");
    await kill(first);
    expect(introduction()).toBe("Um.");

    open();
    expect(field()).toHaveValue("Um. Dois.");
    expect(screen.getByText(/Recuperamos mudanças/)).toBeInTheDocument();
    await wait(1_500);
    expect(introduction()).toBe("Um. Dois.");
  });

  it("descarta a cópia do que já estava no servidor", async () => {
    const first = open();
    network = "sem resposta";
    type("Um.");
    await wait(1_500);
    await kill(first);
    expect(copies()).toHaveLength(1);

    open();
    expect(field()).toHaveValue("Um.");
    expect(screen.getByRole("alert")).toBeEmptyDOMElement();
    expect(copies()).toEqual([]);
  });

  it("se o caderno mudou no servidor, nunca grava por cima, nem na segunda vez", async () => {
    const first = open();
    type("Escrito sem rede.");
    await kill(first);
    writeElsewhere("De outro aparelho.");

    for (const text of ["Escrito sem rede.", "Escrito sem rede. Mais."]) {
      const view = open();
      expect(field()).toHaveValue(text);
      expect(screen.getByText(/alterado em outra aba ou aparelho/)).toBeInTheDocument();
      type("Escrito sem rede. Mais.");
      await wait(60_000);
      view.unmount();
      await wait(0);
    }
    expect(introduction()).toBe("De outro aparelho.");
  });

  it("traz de volta o texto da aba em conflito, mesmo que a outra tenha continuado a salvar", async () => {
    const first = open();
    await wait(10);
    const second = open();
    const [a, b] = [within(first.container), within(second.container)];
    type("Da aba A.", a);
    await wait(1_500);
    type("Da aba B.", b);
    await wait(1_500);
    expect(b.getByText("Não salvo")).toBeInTheDocument();
    type("Da aba A. Mais.", a);
    await wait(1_500);
    expect(introduction()).toBe("Da aba A. Mais.");
    first.unmount();
    await kill(second);

    open();
    expect(field()).toHaveValue("Da aba B.");
    expect(screen.getByText(/alterado em outra aba ou aparelho/)).toBeInTheDocument();
    expect(introduction()).toBe("Da aba A. Mais.");
  });
});

describe("em um conflito", () => {
  beforeEach(async () => {
    open();
    writeElsewhere("Da outra aba.");
    type("O meu texto.");
    await wait(1_500);
    expect(screen.getByText("Não salvo")).toBeInTheDocument();
    expect(copies()).toHaveLength(1);
  });

  it("leva o texto da tela para um novo caderno, sem tocar no outro", async () => {
    network = "offline";
    await click("Salvar como novo caderno");
    expect(screen.getByText("Não foi possível falar com o servidor.")).toBeInTheDocument();
    network = "ok";
    await click("Salvar como novo caderno");
    expect(introduction("novo")).toBe("O meu texto.");
    expect(stored["novo"]).toMatchObject({ title: "Datação (cópia)", classroom: { id: "c" } });
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "novo" }));
    cleanup();
    await wait(60_000);
    expect(introduction()).toBe("Da outra aba.");
    // Nada ficou por salvar, então o último aviso é o do novo caderno.
    render(<ToastRegion />);
    expect(screen.getByText("O seu texto agora está em um novo caderno.")).toBeInTheDocument();
    expect(copies()).toEqual([]);
  });

  it("quem já saiu da turma leva o texto para um caderno sem turma", async () => {
    classrooms = [];
    await click("Salvar como novo caderno");
    expect(introduction("novo")).toBe("O meu texto.");
    expect(stored["novo"]?.classroom).toBeNull();
  });

  it("copia o texto inteiro, com os títulos das partes", async () => {
    await click("Copiar meu texto");
    expect(screen.getByText(/O navegador não deixou copiar/)).toBeInTheDocument();
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    await click("Copiar meu texto");
    expect(writeText).toHaveBeenCalledWith("# Datação\n\n## Introdução\n\nO meu texto.");
    vi.unstubAllGlobals();
  });

  it("fica com a versão salva quando a pessoa escolhe", async () => {
    const before = puts();
    await click("Ficar com a versão salva");
    expect(field()).toHaveValue("Da outra aba.");
    expect(screen.getByText("Salvo")).toBeInTheDocument();
    expect(copies()).toEqual([]);
    type("Da outra aba, e a minha.");
    await wait(1_500);
    expect(introduction()).toBe("Da outra aba, e a minha.");
    expect(puts()).toBe(before + 1);
  });

  it("ao excluir o caderno, apaga também o que ficou no navegador", async () => {
    await click("Excluir caderno");
    await click("Excluir caderno", within(screen.getByRole("dialog")));
    expect(onBack).toHaveBeenCalledOnce();
    cleanup();
    expect(copies()).toEqual([]);
  });
});

it("conta perto do limite, diz qual parte passou e salva as outras", async () => {
  open();
  expect(screen.queryByText(/de 20.000 caracteres/)).not.toBeInTheDocument();
  type("a".repeat(19_250));
  expect(screen.getByText("19.250 de 20.000 caracteres")).toBeInTheDocument();
  type("a".repeat(20_312));
  expect(screen.getByText(/^20.312 de 20.000 caracteres: reduza/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Título do trabalho"), { target: { value: "Outro título" } });
  await wait(1_500);
  expect(screen.getByText(/passou do limite em 312 caracteres/)).toHaveTextContent(/^Introdução/);
  expect(screen.getByText("Salvo em parte")).toBeInTheDocument();
  expect(stored["n"]?.title).toBe("Outro título");
  expect(introduction()).toBe("Começo.");
  await wait(60_000);
  expect(puts()).toBe(1);

  type("Resumi.");
  await wait(1_500);
  expect(screen.getByText("Salvo")).toBeInTheDocument();
  expect(introduction()).toBe("Resumi.");
});
