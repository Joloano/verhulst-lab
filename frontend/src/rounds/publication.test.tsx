import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, Exercise, Submission, User } from "../api/classrooms";
import { UploadDialog } from "../mural/UploadDialog";
import { type Study, SendDialog } from "../studio/SendDialog";
import { FORMATS } from "../studio/publish";
import { Rounds } from "./Rounds";

const professor = { id: "p", name: "Helena", role: "PROFESSOR" as const };
const ana: User = {
  id: "a", name: "Ana", role: "STUDENT", email: null, registration: "20260001",
  must_change_password: false, created_by_id: null, muted_notices: [],
};
const classroom: Classroom = {
  id: "c", title: "EDO I", description: "", invite_code: "EDO-7K2M", archived_at: null, professor,
};
const DEADLINE = "2099-01-10T12:00:00Z";
const round = { id: "r", title: "Rodada 1", deadline: DEADLINE, is_open: true };
const exercise: Exercise = {
  type: "EXERCISE", id: "e", classroom_id: "c", author: professor, title: "Datar um fóssil",
  statement_md: "", canonical_latex: null, default_params: {}, model_hidden: false, attachments: [],
  created_at: "2026-12-20T12:00:00Z", round,
};
const sent: Submission = {
  type: "SUBMISSION", id: "s", classroom_id: "c", exercise_id: null, author: ana, kind: "IMAGE",
  title: "Minha conta", steps_md: "", theory_md: "Meia-vida", equation_latex: null, params_json: {},
  visibility: "PRIVATE", sealed_until: null, locked: false, comment_count: 0,
  created_at: "2026-12-21T12:00:00Z", edited_at: null,
  attachments: [{ id: "f", original_filename: "caderno.png", mime_type: "image/png", size_bytes: 9, page_count: null }],
};

let fromStudio: boolean;
let delivered: boolean;
/** Último pedido que publica: método, endereço e formulário. */
let published: { route: string; form: FormData } | null;
const onSent = vi.fn();
const onOpenInStudio = vi.fn();

beforeEach(() => {
  fromStudio = false;
  delivered = true;
  published = null;
  onSent.mockReset();
  onOpenInStudio.mockReset();
  vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
    const path = input.replace("/api/v1", "");
    if (init.body instanceof FormData) {
      published = { route: `${init.method} ${path}`, form: init.body };
      return Response.json(sent);
    }
    if (path === "/submissions/s") return Response.json(sent);
    const delivery = {
      submission_id: "s", exercise_id: "e", author: ana, title: "Minha conta", kind: "IMAGE",
      from_studio: fromStudio, delivered_at: sent.created_at, late: false,
    };
    const listed = { ...round, focus: "", meeting_at: null, meeting_place: "", exercises: [exercise] };
    return Response.json({
      rounds: [{ ...listed, deliveries: delivered ? [delivery] : [] }],
      students: [],
    });
  });
});

const page = (name: string) => new File([name], name, { type: "image/png" });
const names = () => published?.form.getAll("file").map((file) => (file as File).name);
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

function upload(props: { exercise?: Exercise; correcting?: Submission }) {
  render(<UploadDialog user={ana} classroom={classroom} onClose={vi.fn()} onSent={onSent} {...props} />);
  return waitFor(() =>
    expect(screen.getByRole("button", { name: props.correcting ? "Salvar correção" : "Enviar" })).toBeEnabled(),
  );
}

it("quem já entregou o problema troca a entrega, e o diálogo avisa antes", async () => {
  await upload({ exercise });
  expect(screen.getByText(/Você já entregou este problema em 21\/12\/2026.*toma o lugar daquela/)).toBeInTheDocument();
  await userEvent.upload(screen.getByLabelText("Arquivo"), page("nova.png"));
  await userEvent.type(screen.getByLabelText(/Teoria utilizada/), "Decaimento");
  await press("Enviar");
  await waitFor(() => expect(published?.route).toBe("PUT /submissions/s"));
});

it("a primeira entrega é um envio novo", async () => {
  delivered = false;
  await upload({ exercise });
  await userEvent.upload(screen.getByLabelText("Arquivo"), page("nova.png"));
  await userEvent.type(screen.getByLabelText(/Teoria utilizada/), "Decaimento");
  await press("Enviar");
  await waitFor(() => expect(published?.route).toBe("POST /classrooms/c/submissions"));
  expect(published?.form.get("exercise_id")).toBe("e");
});

it("corrigir traz o que foi escrito e só troca o arquivo se houver outro", async () => {
  await upload({ correcting: sent });
  expect(screen.getByLabelText("Título")).toHaveValue("Minha conta");
  expect(screen.getByLabelText(/Teoria utilizada/)).toHaveValue("Meia-vida");
  expect(screen.getByLabelText(/Visível só para mim/)).toBeChecked();
  expect(screen.getByText(/continua caderno.png/)).toBeInTheDocument();
  await press("Salvar correção");
  await waitFor(() => expect(published?.route).toBe("PUT /submissions/s"));
  expect(published?.form.get("kind")).toBe("IMAGE");
  expect(names()).toEqual([]);
});

it("junta as fotos das páginas, na ordem que a pessoa escolher", async () => {
  await upload({ correcting: sent });
  const input = screen.getByLabelText("Trocar o arquivo (opcional)");
  // Pela câmera do celular, elas chegam uma por vez.
  await userEvent.upload(input, page("2.png"));
  await userEvent.upload(input, [page("1.png"), page("borrada.png")]);
  await press("Subir 1.png");
  await press("Tirar borrada.png");
  const list = within(screen.getByRole("list", { name: "Arquivos escolhidos" }));
  expect(list.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    expect.stringContaining("1.png"), expect.stringContaining("2.png"),
  ]);
  await press("Salvar correção");
  await waitFor(() => expect(names()).toEqual(["1.png", "2.png"]));
});

it("recusa fotos demais e PDF misturado com fotos", async () => {
  await upload({ correcting: sent });
  const input = screen.getByLabelText("Trocar o arquivo (opcional)");
  await userEvent.upload(input, Array.from({ length: 11 }, (_, i) => page(`${i}.png`)));
  expect(screen.getByRole("alert")).toHaveTextContent("São até 10 fotos");
  const pdf = new File(["%PDF"], "lista.pdf", { type: "application/pdf" });
  await userEvent.upload(input, [page("1.png"), pdf]);
  expect(screen.getByRole("alert")).toHaveTextContent("Envie um PDF por vez");
  // O PDF sozinho toma o lugar das fotos já escolhidas.
  await userEvent.upload(input, page("1.png"));
  await userEvent.upload(input, pdf);
  await press("Salvar correção");
  await waitFor(() => expect(names()).toEqual(["lista.pdf"]));
  expect(published?.form.get("kind")).toBe("PDF");
});

// -------------------------------------------------------------------------------- Estúdio

const study: Study = { steps_md: "$$x=1$$", equation_latex: "y'=y", params_json: "{}" };
const compose = vi.fn(async () => study);

function send(correcting: Submission | null, linked: Exercise | null = null) {
  render(
    <SendDialog
      user={ana} classroom={classroom} exercise={linked} correcting={correcting} title="Minha conta"
      formats={FORMATS} compose={compose} onClose={vi.fn()} onSent={onSent}
    />,
  );
}
const solution: Submission = { ...sent, kind: "PDF", equation_latex: "y'=y", attachments: [] };

it("a própria solução, reaberta no Estúdio, volta com a teoria e o formato", async () => {
  delivered = false;
  send(solution);
  expect(screen.getByRole("dialog", { name: "Salvar correção" })).toBeInTheDocument();
  expect(screen.getByLabelText(/Teoria utilizada/)).toHaveValue("Meia-vida");
  expect(screen.getByRole("radio", { name: "PDF" })).toBeChecked();
  expect(screen.getByRole("radio", { name: /Trocar a de 21\/12\/2026/ })).toBeChecked();
  await press("Salvar correção");
  await waitFor(() => expect(published?.route).toBe("PUT /submissions/s"));
  expect(compose).toHaveBeenLastCalledWith("PDF", { title: "Minha conta", theory: "Meia-vida" });
});

it("fora de uma rodada, a correção também pode virar outro envio", async () => {
  delivered = false;
  send(solution);
  await userEvent.click(screen.getByRole("radio", { name: /Manter, e publicar esta/ }));
  await userEvent.selectOptions(await screen.findByLabelText(/É a solução de qual problema/), "Nenhum deles");
  await press("Publicar");
  await waitFor(() => expect(published?.route).toBe("POST /classrooms/c/submissions"));
});

it("em sigilo, a correção só pode tomar o lugar da entrega", async () => {
  send({ ...solution, exercise_id: "e", sealed_until: DEADLINE }, exercise);
  expect(screen.getByText(/toma o lugar da sua entrega/)).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /Manter/ })).not.toBeInTheDocument();
  await press("Salvar correção");
  await waitFor(() => expect(published?.route).toBe("PUT /submissions/s"));
});

it("depois do prazo, a entrega não muda, e a nova versão é outro envio", async () => {
  const closed = { ...exercise, round: { ...round, is_open: false } };
  send({ ...solution, exercise_id: "e", locked: true }, closed);
  expect(screen.getByText(/a sua entrega não muda mais/)).toBeInTheDocument();
  await press("Publicar");
  await waitFor(() => expect(published?.route).toBe("POST /classrooms/c/submissions"));
});

// -------------------------------------------------------------------------------- Rodadas

const showRounds = () =>
  render(<Rounds user={ana} classroom={classroom} onOpenInStudio={onOpenInStudio} />);
const CORRECT = "Corrigir a entrega de Datar um fóssil";

it("na rodada, quem já entregou corrige, em vez de começar de novo", async () => {
  fromStudio = true;
  const first = showRounds();
  await userEvent.click(await screen.findByRole("button", { name: CORRECT }));
  expect(onOpenInStudio).toHaveBeenCalledWith({ kind: "solucao", id: "s" });
  expect(screen.queryByRole("button", { name: "Resolver no Estúdio" })).not.toBeInTheDocument();
  first.unmount();

  // Uma foto não abre no Estúdio: o diálogo busca o envio para preencher os campos.
  fromStudio = false;
  showRounds();
  await userEvent.click(await screen.findByRole("button", { name: CORRECT }));
  expect(await screen.findByLabelText("Título")).toHaveValue("Minha conta");
});
