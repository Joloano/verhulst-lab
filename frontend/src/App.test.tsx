import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { Exercise, Submission } from "./api/classrooms";
import { session } from "./api/session";
import { App } from "./App";
import { FakeDrafts } from "./studio/fakeDrafts";

vi.mock("plotly.js-basic-dist-min", () => ({
  default: { react: vi.fn(), purge: vi.fn(), toImage: vi.fn(), relayout: vi.fn() },
}));
vi.mock("./writing/RichText", () => ({
  RichText: (props: { initial: string; label: string; onChange: (v: string) => void }) => (
    <textarea
      aria-label={props.label}
      defaultValue={props.initial}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));
vi.mock("./math/MathField", () => ({
  MathField: (props: { value: string; label: string; onChange: (v: string) => void }) => (
    <input
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));

vi.mock("./library/Library", () => ({
  Library: () => {
    throw new Error("falha proposital");
  },
}));

const professor = { id: "p", name: "Helena", role: "PROFESSOR" as const };
const student = { id: "s", name: "Ana", role: "STUDENT" as const, email: "ana@example.com", registration: "20260001", must_change_password: false, created_by_id: null, muted_notices: []  };
const classroom = {
  id: "c", title: "EDO I", description: "", invite_code: "EDO-7K2M", archived_at: null, professor,
};
const exercise: Exercise = {
  type: "EXERCISE", id: "e", classroom_id: "c", author: professor, title: "Lista 1",
  statement_md: "Resolva com $K=80$.", canonical_latex: "P'=rP", attachments: [],
  default_params: { values: { r: 0.8 }, y0: 25, dt: -1, view: "invalida" },
  round: null, model_hidden: false,
  created_at: "2026-12-23T12:00:00Z",
};
const equation = {
  equation_type: "ODE_1ST", dependent_var: "P", independent_var: "t", rhs_expression: "r * P",
  analytic_closed_form: null,
  isolated_latex: null,
  detected_parameters: [{ name: "r", default: 0.5, min: 0, max: 3, step: 0.01 }],
};

type Handler = (body: FormData | string | null, headers: Headers) => Response;
// Carregadas sob demanda no app; aqui, antes, para o MathJax não consumir o tempo dos testes.
beforeAll(async () => {
  await Promise.all([import("./mural/Mural"), import("./studio/Studio"), import("./learn/Lessons"), import("./doubts/Doubts")]);
}, 30_000);

let routes: Record<string, Handler>;
let drafts: FakeDrafts;
const calls: string[] = [];

beforeEach(() => {
  calls.length = 0;
  drafts = new FakeDrafts();
  localStorage.clear();
  window.location.hash = "mural";
  session.set(null);
  routes = {
    "GET /classrooms/c/lessons": () => Response.json({ released: { logistica: 1 }, responses: [] }),
    "GET /notebooks": () => Response.json([{ feedback_unread: true }, { feedback_unread: false }]),
    "GET /auth/me": () => Response.json(student),
    "GET /auth/signup": () => Response.json({ professor_code_required: true }),
    "GET /classrooms": () => Response.json([classroom]),
    "GET /classrooms/c/conversations": () =>
      Response.json([{ student, unread: 2, last_at: "2026-12-23T12:00:00Z", awaiting_reply: false }]),
    "GET /classrooms/c/feed": () => Response.json({ items: [exercise], next_cursor: null }),
    "GET /exercises/e": () => Response.json(exercise),
    "POST /math/parse": () => Response.json(equation),
  };
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const path = input.replace("/api/v1", "").split("?")[0];
    const key = `${init.method ?? "GET"} ${path}`;
    calls.push(key);
    const draft = drafts.answer(input, init);
    if (draft) return draft;
    const handler = routes[key];
    if (!handler) throw new Error(`Rota não simulada: ${key}`);
    return handler((init.body as FormData | string) ?? null, new Headers(init.headers));
  });
});

const signIn = () => session.set({ access_token: "a" });

it("entra com e-mail e senha e mostra o mural da turma", async () => {
  routes["POST /auth/login"] = (body) => {
    expect(JSON.parse(String(body))).toEqual({ login: "20260001", password: "senha-segura" });
    return Response.json({ access_token: "a" });
  };
  render(<App />);
  await userEvent.type(screen.getByLabelText(/SIAPE ou matrícula/), "20260001");
  await userEvent.type(screen.getByLabelText("Senha"), "senha-segura");
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
  expect(await screen.findByRole("button", { name: /Lista 1/ })).toBeInTheDocument();
  expect(screen.getByText("EDO-7K2M")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Novo exercício" })).not.toBeInTheDocument();
});

it("a barra conta as mensagens e as devolutivas que a pessoa não abriu", async () => {
  signIn();
  render(<App />);
  expect(await screen.findByRole("tab", { name: "Dúvidas 2 novas" })).toBeInTheDocument();
  expect(await screen.findByRole("tab", { name: "Caderno 1 nova devolutiva" })).toBeInTheDocument();
});

it("a falha de uma aba não derruba a barra nem as outras abas", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  signIn();
  render(<App />);
  await userEvent.click(await screen.findByRole("tab", { name: /Gráficos$/ }));
  expect(await screen.findByText(/Esta parte parou de funcionar/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Recarregar a página" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Mural" }));
  expect(await screen.findByRole("button", { name: /Lista 1/ })).toBeInTheDocument();
  expect(screen.queryByText(/parou de funcionar/)).not.toBeInTheDocument();
});

it("renova a sessão expirada e repete a requisição", async () => {
  session.set({ access_token: "velho" });
  routes["GET /auth/me"] = (_, headers) =>
    headers.get("Authorization") === "Bearer novo"
      ? Response.json(student)
      : Response.json({ detail: "Sessão inválida" }, { status: 401 });
  routes["POST /auth/refresh"] = () =>
    Response.json({ access_token: "novo" });
  render(<App />);
  expect(await screen.findByRole("button", { name: /Lista 1/ })).toBeInTheDocument();
  expect(session.get()?.access_token).toBe("novo");
});

it("volta ao login quando a renovação é recusada", async () => {
  signIn();
  const denied = () => Response.json({ detail: "Sessão inválida" }, { status: 401 });
  routes["GET /auth/me"] = denied;
  routes["POST /auth/refresh"] = denied;
  render(<App />);
  expect(await screen.findByLabelText("Senha")).toBeInTheDocument();
});

it("abre o exercício no Estúdio com os parâmetros do professor e publica a solução", async () => {
  signIn();
  let sent: FormData | null = null;
  routes["POST /classrooms/c/submissions"] = (body) => {
    sent = body as FormData;
    return Response.json({ id: "x" } as Submission, { status: 201 });
  };
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: /Lista 1/ }));
  await userEvent.click(screen.getByRole("button", { name: "Resolver no Estúdio" }));
  expect(await screen.findByRole("slider", { name: "r" })).toHaveValue("0.8");
  expect(window.location.hash).toBe("#estudio/exercicio/e");
  expect(screen.getByRole("slider", { name: "P0" })).toHaveValue("25");
  // dt = -1 é inválido: vale o padrão.
  expect(screen.getByRole("slider", { name: "dt" })).toHaveValue("0.5");

  await userEvent.click(screen.getByRole("button", { name: "Publicar no mural" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Publicar" }));
  await waitFor(() => expect(sent).not.toBeNull());
  const form = sent as unknown as FormData;
  expect(form.get("kind")).toBe("INTERACTIVE");
  expect(form.get("exercise_id")).toBe("e");
  expect(JSON.parse(String(form.get("params_json")))).toMatchObject({ values: { r: 0.8 }, y0: 25 });
  expect(form.has("file")).toBe(false);
  await waitFor(() => expect(window.location.hash).toBe("#mural"));
  expect(screen.getByText("Solução publicada no mural.")).toBeInTheDocument();
});

const sealed: Exercise = {
  ...exercise,
  round: { id: "r", title: "Rodada 1", deadline: "2099-01-01T12:00:00Z", is_open: true },
};

it("ao recarregar, reabre o exercício com a rodada e o rascunho", async () => {
  signIn();
  routes["GET /exercises/e"] = () => Response.json(sealed);
  window.location.hash = "estudio/exercicio/e";
  const first = render(<App />);
  expect(await screen.findByText(/Rodada 1: a sua solução fica em sigilo até/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Explicar" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Passo 1, explicação" }), "Separei.");
  // Logo depois da última tecla, antes do tempo de guardar.
  window.dispatchEvent(new Event("pagehide"));
  first.unmount();

  render(<App />);
  expect(await screen.findByRole("textbox", { name: "Passo 1, explicação" })).toHaveValue("Separei.");
  expect(screen.getByText("Recuperamos o que você estava fazendo.")).toBeInTheDocument();
  expect(screen.getByText(/Resolva com/)).toBeInTheDocument();
  // Só dá para publicar depois que a equação é lida.
  await screen.findByRole("slider", { name: "r" });
  await userEvent.click(screen.getByRole("button", { name: "Publicar no mural" }));
  expect(within(screen.getByRole("dialog")).getByText(/Os colegas só veem a sua solução depois do prazo/)).toBeInTheDocument();
});

it("os botões de voltar e avançar do navegador alternam entre o mural e o exercício", async () => {
  signIn();
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: /Lista 1/ }));
  await userEvent.click(screen.getByRole("button", { name: "Resolver no Estúdio" }));
  await userEvent.type(await screen.findByLabelText("Título da resolução"), " feita");
  window.history.back();
  expect(await screen.findByRole("button", { name: /Lista 1/ })).toBeInTheDocument();
  window.history.forward();
  await waitFor(() => expect(window.location.hash).toBe("#estudio/exercicio/e"));
  expect(screen.getByLabelText("Título da resolução")).toHaveValue("Lista 1 feita");

  // A aba volta ao mesmo trabalho; "Estudo livre" abre outro, sem o exercício.
  await userEvent.click(screen.getByRole("tab", { name: "Mural" }));
  await userEvent.click(screen.getByRole("tab", { name: "Estúdio" }));
  expect(window.location.hash).toBe("#estudio/exercicio/e");
  await userEvent.click(screen.getByRole("button", { name: "Estudo livre" }));
  await waitFor(() => expect(screen.getByLabelText("Título da resolução")).toHaveValue(""));
  expect(window.location.hash).toBe("#estudio");
  expect(screen.queryByText(/Resolva com/)).not.toBeInTheDocument();
});

it("o endereço de outra turma leva a ela", async () => {
  signIn();
  localStorage.setItem("verhulst.classroom", "d");
  routes["GET /classrooms"] = () => Response.json([{ ...classroom, id: "d", title: "Cálculo" }, classroom]);
  for (const path of ["conversations", "lessons"]) {
    routes[`GET /classrooms/d/${path}`] = () => Response.json([]);
  }
  window.location.hash = "estudio/exercicio/e";
  render(<App />);
  expect(await screen.findByText(/Resolva com/)).toBeInTheDocument();
  expect(screen.getByLabelText("Turma")).toHaveDisplayValue("EDO I");
});

it("o link de um e-mail abre a seção na turma certa, e o endereço volta ao normal", async () => {
  signIn();
  localStorage.setItem("verhulst.classroom", "d");
  routes["GET /classrooms"] = () =>
    Response.json([{ ...classroom, id: "d", title: "Cálculo" }, classroom]);
  routes["GET /classrooms/d/conversations"] = () => Response.json([]);
  routes["GET /classrooms/c/conversations/s"] = () =>
    Response.json({ items: [], has_earlier: false, as_of: "2026-12-23T12:00:00Z" });
  window.location.hash = "duvidas/c";
  render(<App />);
  expect(await screen.findByRole("region", { name: "Conversa com Helena" })).toBeInTheDocument();
  expect(screen.getByLabelText("Turma")).toHaveDisplayValue("EDO I");
  expect(window.location.hash).toBe("#duvidas");
  // Quem saiu da turma fica na que estava.
  await userEvent.selectOptions(screen.getByLabelText("Turma"), "Cálculo");
  routes["GET /classrooms/d/conversations/s"] = routes["GET /classrooms/c/conversations/s"];
  window.location.hash = "duvidas/outra";
  await waitFor(() => expect(window.location.hash).toBe("#duvidas"));
  expect(screen.getByLabelText("Turma")).toHaveDisplayValue("Cálculo");
});

it("explica quando o exercício do endereço não existe mais e oferece saída", async () => {
  signIn();
  routes["GET /exercises/e"] = () =>
    Response.json({ detail: "Exercício não encontrado." }, { status: 404 });
  window.location.hash = "estudio/exercicio/e";
  render(<App />);
  expect(await screen.findByText("Exercício não encontrado.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Abrir o Estúdio em branco" }));
  expect(await screen.findByLabelText("Título da resolução")).toHaveValue("");
});

it("mostra publicação de exercício só ao dono e exibe erros do servidor no formulário", async () => {
  signIn();
  routes["GET /auth/me"] = () => Response.json({ ...professor, email: "h@example.com", registration: "20260001", must_change_password: false, created_by_id: null, muted_notices: []  });
  routes["POST /classrooms/c/exercises"] = () =>
    Response.json({ detail: "Envie um arquivo PDF, PNG, JPEG ou WebP." }, { status: 422 });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Novo exercício" }));
  await userEvent.type(screen.getByLabelText("Título"), "Lista 2");
  await userEvent.click(screen.getByRole("button", { name: "Publicar exercício" }));
  expect(await screen.findByText("Envie um arquivo PDF, PNG, JPEG ou WebP.")).toBeInTheDocument();
});

it("orienta quem ainda não tem turma", async () => {
  signIn();
  routes["GET /classrooms"] = () => Response.json([]);
  routes["POST /classrooms/join"] = () =>
    Response.json({ detail: "Código de convite não encontrado." }, { status: 404 });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Entrar com código" }));
  await userEvent.type(screen.getByLabelText(/Código de convite/), "EDO-XXXX");
  await userEvent.click(screen.getByRole("button", { name: "Entrar na turma" }));
  expect(await screen.findByText("Código de convite não encontrado.")).toBeInTheDocument();
});

it("pede SIAPE ao professor e matrícula ao estudante no cadastro", async () => {
  render(<App />);
  await userEvent.click(screen.getByRole("tab", { name: "Criar conta" }));
  expect(screen.getByLabelText(/Matrícula/)).toBeRequired();
  expect(screen.getByLabelText(/E-mail \(opcional\)/)).not.toBeRequired();
  await userEvent.click(screen.getByRole("radio", { name: "Sou professor" }));
  expect(screen.getByLabelText(/SIAPE/)).toBeRequired();
  expect(screen.getByLabelText(/^E-mail/)).toBeRequired();
  expect(await screen.findByLabelText(/Código de professor/)).toBeRequired();
});

it("obriga a trocar a senha provisória antes de entrar", async () => {
  signIn();
  let pending = true;
  routes["GET /auth/me"] = () => Response.json({ ...student, must_change_password: pending });
  routes["POST /auth/me/password"] = () => {
    pending = false;
    return Response.json({ access_token: "b" });
  };
  render(<App />);
  await userEvent.type(await screen.findByLabelText("Senha provisória"), "abcd-efgh");
  expect(screen.queryByRole("tab", { name: "Mural" })).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText(/Nova senha/), "minha-senha");
  await userEvent.click(screen.getByRole("button", { name: "Trocar senha" }));
  expect(await screen.findByRole("tab", { name: "Mural" })).toBeInTheDocument();
  expect(session.get()?.access_token).toBe("b");
});

it("mostra a aba Turma só ao dono da turma", async () => {
  signIn();
  window.location.hash = "turma";
  render(<App />);
  expect(await screen.findByRole("heading", { name: "Do problema à equação logística" })).toBeInTheDocument();
  expect(screen.queryByRole("tab", { name: "Turma" })).not.toBeInTheDocument();
});

it("a turma arquivada sai da lista principal e fica só para leitura", async () => {
  signIn();
  const old = { ...classroom, id: "d", title: "EDO I, 2025", archived_at: "2026-07-01T12:00:00Z" };
  routes["GET /classrooms"] = () => Response.json([old, classroom]);
  const done = { ...exercise, classroom_id: "d" };
  routes["GET /classrooms/d/feed"] = () => Response.json({ items: [done], next_cursor: null });
  routes["GET /exercises/e"] = () => Response.json(done);
  routes["GET /classrooms/d/conversations"] = () => Response.json([]);
  routes["GET /classrooms/d/conversations/s"] = () =>
    Response.json({ items: [], has_earlier: false, as_of: "2026-12-23T12:00:00Z" });
  routes["GET /classrooms/d/lessons"] = () =>
    Response.json({ released: { logistica: 1 }, responses: [] });
  render(<App />);
  // A mais nova está arquivada: abre a que está em uso.
  await screen.findByRole("button", { name: /Lista 1/ });
  const select = screen.getByLabelText("Turma");
  expect(select).toHaveDisplayValue("EDO I");
  expect(within(select).getByRole("group", { name: "Arquivadas" })).toHaveTextContent("EDO I, 2025");
  expect(screen.getAllByRole("button", { name: "Enviar foto ou PDF" })).not.toHaveLength(0);

  await userEvent.selectOptions(select, "EDO I, 2025");
  expect(await screen.findByText(/Turma arquivada em .*, só para leitura/)).toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: /Lista 1/ }));
  for (const name of ["Enviar foto ou PDF", "Tirar dúvida", /^Copiar código/]) {
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  }
  await userEvent.click(screen.getByRole("button", { name: "Abrir no Estúdio" }));
  await screen.findByRole("slider", { name: "r" });
  expect(screen.getByRole("button", { name: "Baixar PNG" })).toBeEnabled();
  for (const name of ["Publicar no mural", "Salvar gráfico"]) {
    expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
  }
  await userEvent.click(screen.getByRole("tab", { name: /^Dúvidas/ }));
  expect(await screen.findByText("Nenhuma mensagem nesta conversa.")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Mensagem" })).not.toBeInTheDocument();
});

it("recupera a sessão pelo cookie e não guarda token no navegador", async () => {
  signIn();
  session.reset(); // como ao recarregar a página
  routes["POST /auth/refresh"] = () => Response.json({ access_token: "novo" });
  render(<App />);
  expect(await screen.findByRole("button", { name: /Lista 1/ })).toBeInTheDocument();
  expect(JSON.stringify(localStorage)).not.toContain("novo");
});

it("sair encerra a sessão no servidor", async () => {
  signIn();
  routes["POST /auth/logout"] = () => new Response(null, { status: 204 });
  render(<App />);
  await userEvent.click(await screen.findByRole("button", { name: "Sair" }));
  expect(await screen.findByLabelText("Senha")).toBeInTheDocument();
  expect(calls).toContain("POST /auth/logout");
});

it("segue a saída feita em outra aba", async () => {
  signIn();
  render(<App />);
  await screen.findByRole("button", { name: /Lista 1/ });
  window.dispatchEvent(new StorageEvent("storage", { key: "verhulst.signedIn", newValue: null }));
  expect(await screen.findByLabelText("Senha")).toBeInTheDocument();
});

it("volta à página inicial ao clicar na marca, mesmo dentro de uma aula", async () => {
  signIn();
  render(<App />);
  await screen.findByRole("button", { name: /Lista 1/ });
  const home = screen.getByRole("link", { name: "Verhulst Lab" });
  await userEvent.click(home);
  await userEvent.click(await screen.findByRole("button", { name: "Começar a aula 1" }));
  expect(screen.queryByRole("heading", { name: "Do problema à equação logística" })).not.toBeInTheDocument();
  await userEvent.click(home);
  expect(await screen.findByRole("heading", { name: "Do problema à equação logística" })).toBeInTheDocument();
});

it("leva a dúvida de um exercício ao professor e marca as respostas como lidas", async () => {
  signIn();
  const messages = [{ id: "m", author_id: "p", body: "Pode perguntar.", created_at: "2026-12-23T12:00:00Z", read_at: null }];
  routes["GET /classrooms/c/conversations/s"] = () =>
    Response.json({ items: messages, has_earlier: false, as_of: "2026-12-23T12:00:00Z" });
  routes["POST /classrooms/c/conversations/s/read"] = () => new Response(null, { status: 204 });
  let sent = "";
  routes["POST /classrooms/c/conversations/s"] = (body) => {
    sent = (JSON.parse(String(body)) as { body: string }).body;
    return Response.json({ ...messages[0], id: "n", author_id: "s", body: sent }, { status: 201 });
  };
  render(<App />);
  expect(await screen.findByRole("tab", { name: /^Dúvidas\s*2\s*novas$/ })).toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: /Lista 1/ }));
  await userEvent.click(screen.getByRole("button", { name: "Tirar dúvida" }));
  expect(await screen.findByText("Pode perguntar.")).toBeInTheDocument();
  await waitFor(() => expect(calls).toContain("POST /classrooms/c/conversations/s/read"));
  const field = screen.getByLabelText("Mensagem");
  expect(field).toHaveValue("Sobre o exercício **Lista 1**:");
  await userEvent.type(field, " como começo?");
  await userEvent.click(screen.getByRole("button", { name: "Enviar" }));
  await waitFor(() => expect(sent).toBe("Sobre o exercício **Lista 1**: como começo?"));
  await waitFor(() => expect(screen.getByLabelText("Mensagem")).toHaveValue(""));
});
