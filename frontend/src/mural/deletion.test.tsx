import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, Exercise, Submission, User } from "../api/classrooms";
import { Rounds } from "../rounds/Rounds";
import { ToastRegion } from "../ui/toast";
import { Mural } from "./Mural";

const person = (id: string, name: string, role: User["role"]): User => ({
  id, name, role, email: null, registration: id, must_change_password: false, created_by_id: null, muted_notices: [],
});
const helena = person("p", "Helena", "PROFESSOR");
const ana = person("a", "Ana", "STUDENT");
const bruno = person("b", "Bruno", "STUDENT");
const classroom: Classroom = {
  id: "c", title: "EDO I", description: "", invite_code: "EDO-7K2M", archived_at: null, professor: helena,
};
const DEADLINE = "2099-01-10T12:00:00Z";
const exercise: Exercise = {
  type: "EXERCISE", id: "e", classroom_id: "c", author: helena, title: "Datar um fóssil", statement_md: "",
  canonical_latex: null, default_params: {}, model_hidden: false, attachments: [], created_at: "2026-12-20T12:00:00Z",
  round: { id: "r", title: "Rodada 1", deadline: DEADLINE, is_open: true },
};
const photo: Submission = {
  type: "SUBMISSION", id: "s", classroom_id: "c", exercise_id: null, author: ana, kind: "IMAGE",
  title: "Foto errada", steps_md: "", theory_md: "", equation_latex: null, params_json: {},
  visibility: "CLASS_FEED", sealed_until: null, attachments: [], comment_count: 2, created_at: "2026-12-21T12:00:00Z",
  locked: false, edited_at: null,
};
const comments = [
  { id: "c1", author: ana, body: "Fui eu", created_at: "2026-12-21T13:00:00Z" },
  { id: "c2", author: bruno, body: "Ofensa", created_at: "2026-12-21T14:00:00Z" },
];

let items: (Exercise | Submission)[];
let open: boolean;
/** Pedidos que mudam alguma coisa. */
let sent: string[];
let refusal: string | null;

beforeEach(() => {
  items = [photo, exercise];
  open = true;
  sent = [];
  refusal = null;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const path = input.replace("/api/v1", "").replace(/\?.*/, "");
    if (init.method && init.method !== "GET") {
      sent.push([init.method, path, init.body].filter(Boolean).join(" "));
      if (refusal) return Response.json({ detail: refusal }, { status: 403 });
      if (init.method !== "DELETE") return Response.json(exercise);
      items = items.filter((item) => !path.endsWith(`/${item.id}`));
      return new Response(null, { status: 204 });
    }
    if (path.endsWith("/comments")) return Response.json(comments);
    if (path.endsWith("/rounds")) {
      const delivery = {
        submission_id: "s", exercise_id: "e", author: ana, title: "Minha entrega", kind: "PDF",
        from_studio: false, delivered_at: photo.created_at, late: false,
      };
      const round = { ...exercise.round, is_open: open, focus: "", meeting_at: null, meeting_place: "" };
      return Response.json({ rounds: [{ ...round, exercises: [exercise], deliveries: [delivery] }], students: [] });
    }
    return Response.json({ items, next_cursor: null });
  });
});

function show(user: User, screenName: "mural" | "rodadas" = "mural") {
  const props = { user, classroom, onOpenInStudio: vi.fn(), onAsk: vi.fn() };
  render(<>{screenName === "mural" ? <Mural {...props} /> : <Rounds {...props} />}<ToastRegion /></>);
}
const select = async (title: string) =>
  userEvent.click(await screen.findByRole("button", { name: new RegExp(title) }));
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const confirm = (name: string) =>
  userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));

it("só quem enviou e o professor podem excluir uma publicação", async () => {
  for (const [user, allowed] of [[ana, true], [helena, true], [bruno, false]] as const) {
    show(user);
    await select("Foto errada");
    await screen.findByText("Ofensa");
    expect(button("Excluir") !== null, user.name).toBe(allowed);
    document.body.innerHTML = "";
  }
});

it("excluir pede confirmação, e a publicação sai do mural", async () => {
  show(ana);
  await select("Foto errada");
  await userEvent.click(button("Excluir") as HTMLElement);
  expect(screen.getByRole("dialog")).toHaveTextContent(/com o arquivo e os comentários.*Não dá para desfazer/);
  expect(sent).toEqual([]);
  await confirm("Excluir publicação");
  expect(await screen.findByText("Publicação excluída.")).toBeInTheDocument();
  expect(sent).toEqual(["DELETE /submissions/s"]);
  await waitFor(() => expect(button(/Foto errada/)).not.toBeInTheDocument());
});

it("uma recusa do servidor aparece no diálogo, que continua aberto", async () => {
  refusal = "Só quem publicou ou o professor da turma pode excluir.";
  show(ana);
  await select("Foto errada");
  await userEvent.click(button("Excluir") as HTMLElement);
  await confirm("Excluir publicação");
  expect(await screen.findByRole("alert")).toHaveTextContent(refusal);
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("em sigilo, o autor retira a entrega e sabe até quando pode mandar outra", async () => {
  items = [{ ...photo, exercise_id: "e", sealed_until: DEADLINE }];
  show(ana);
  await select("Foto errada");
  await userEvent.click(button("Retirar entrega") as HTMLElement);
  expect(screen.getByRole("dialog")).toHaveTextContent(/entregar outra solução até 10\/01\/2099/);
  await confirm("Retirar entrega");
  expect(await screen.findByText("Entrega retirada.")).toBeInTheDocument();
});

it("cada um exclui o próprio comentário, e o professor, o de qualquer pessoa", async () => {
  show(bruno);
  await select("Foto errada");
  await screen.findByText("Ofensa");
  expect(button("Excluir comentário de Bruno")).toBeInTheDocument();
  expect(button("Excluir comentário de Ana")).not.toBeInTheDocument();
  document.body.innerHTML = "";

  show(helena);
  await select("Foto errada");
  await userEvent.click(await screen.findByRole("button", { name: "Excluir comentário de Bruno" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("O comentário de Bruno some para todos.");
  await confirm("Excluir comentário");
  expect(await screen.findByText("Comentário excluído.")).toBeInTheDocument();
  expect(sent).toEqual(["DELETE /comments/c2"]);
  expect(screen.queryByText("Ofensa")).not.toBeInTheDocument();
  expect(screen.getByText("Fui eu")).toBeInTheDocument();
});

it("ao excluir um exercício, o professor sabe o que acontece com as soluções", async () => {
  show(helena);
  await select("Datar um fóssil");
  await userEvent.click(button("Excluir") as HTMLElement);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("As soluções já enviadas não são apagadas, mas ficam visíveis só a quem enviou e a você.");
  await confirm("Excluir exercício");
  expect(await screen.findByText("Exercício excluído.")).toBeInTheDocument();
  expect(sent).toEqual(["DELETE /exercises/e"]);
});

it("na rodada aberta, o aluno retira a própria entrega; encerrada, não", async () => {
  show(ana, "rodadas");
  await userEvent.click(await screen.findByRole("button", { name: "Retirar a entrega de Datar um fóssil" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("Minha entrega some para todos");
  await confirm("Retirar entrega");
  expect(sent).toEqual(["DELETE /submissions/s"]);
  document.body.innerHTML = "";

  open = false;
  show(ana, "rodadas");
  await screen.findByRole("button", { name: "Apresentar a solução de Ana" });
  expect(button(/^Retirar/)).not.toBeInTheDocument();
});

it("tirar um problema da rodada aberta avisa que as soluções abrem, e oferece excluí-lo", async () => {
  show(helena, "rodadas");
  const leave = "Tirar da rodada o problema Datar um fóssil";
  await userEvent.click(await screen.findByRole("button", { name: leave }));
  expect(screen.getByRole("dialog")).toHaveTextContent("A solução já entregue abre agora para a turma.");
  await userEvent.click(screen.getByRole("button", { name: "Excluir o exercício" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("some do Mural e de Rodada 1");
  await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(sent).toEqual([]);

  await userEvent.click(screen.getByRole("button", { name: leave }));
  await confirm("Tirar da rodada");
  expect(await screen.findByText("Problema tirado da rodada.")).toBeInTheDocument();
  expect(sent).toEqual(['PATCH /exercises/e {"round_id":null}']);
});
