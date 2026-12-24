import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Classroom, Submission, User } from "../api/classrooms";
import { listMyNotebooks, type Notebook, type NotebookRef } from "../api/notebooks";
import { useResource } from "../ui/hooks";
import { markdownToDoc } from "../writing/richMarkdown";
import { draftFromSubmission } from "./fromSubmission";
import { escapeLatex, markdownToLatex, notebookToLatex } from "./latex";
import { NotebookEditor } from "./NotebookEditor";
import { Notebooks } from "./Notebooks";
import { citation, LIBRARY, sortReferences, uncited } from "./structure";

vi.mock("../writing/RichText", () => ({
  RichText: (props: { initial: string; label: string; onChange: (v: string) => void }) => (
    <textarea
      aria-label={props.label}
      defaultValue={props.initial}
      onChange={(event) => props.onChange(event.target.value)}
    />
  ),
}));
vi.mock("plotly.js-basic-dist-min", () => ({ default: {} }));

const user = { id: "s", name: "Ana", role: "STUDENT" } as User;
const [allevato = "", boyce = "", , , solin = "", zill = ""] = LIBRARY;
const notebook: Notebook = {
  id: "n", title: "Datação & decaimento", author: user, shared: false, feedback: "",
  classroom: { id: "c", title: "EDO I" }, figure_titles: { g: "Meia-vida" },
  updated_at: "2026-12-23T12:00:00Z",
  feedback_at: null, feedback_unread: false, changed_since_feedback: false,
  content: {
    authors: [],
    advisors: [],
    sections: { abstract: "Um resumo.", introduction: "Segundo Zill, $N'=-kN$ vale 100%." },
    references: [zill, boyce],
    figures: [{ graph_id: "g", caption: "Meia-vida" }],
  },
};

it("monta a citação e aponta referências que o texto não usa", () => {
  expect(LIBRARY.map(citation)).toEqual([
    "(ALLEVATO; ONUCHIC, 2004)", "(BOYCE; DIPRIMA, 2009)", "(DULLIUS; ARAUJO; VEIT, 2011)",
    "(EVES, 2004)", "(ŠOLÍN, 2005)", "(ZILL, 2016)",
  ]);
  expect(uncited(notebook.content)).toEqual([boyce]);
  expect(sortReferences([zill, solin, allevato])).toEqual([allevato, solin, zill]);
});

it("exporta LaTeX que compila: escapa o texto e preserva as fórmulas", () => {
  expect(markdownToLatex("Custa **R\\$ 5** & 10%\n\n$$\nx_1^2\n$$\n\n1. a\n2. b")).toBe(
    "Custa \\textbf{R\\$ 5} \\& 10\\%\n\n\\[\nx_1^2\n\\]\n\n\\begin{enumerate}\n  \\item a\n  \\item b\n\\end{enumerate}",
  );
  const source = notebookToLatex(notebook);
  expect(source).toContain("\\title{Datação \\& decaimento}");
  expect(source).toContain("\\section{Introdução}\n\nSegundo Zill, $N'=-kN$ vale 100\\%.");
  expect(source).toContain("\\includegraphics[width=0.85\\textwidth]{figura-1.png}");
  expect(source.indexOf("BOYCE")).toBeLessThan(source.indexOf("ZILL"));
  expect(source).toContain("\\textbf{Equações diferenciais com aplicações em modelagem}");
});

it("traz a solução publicada em um formato que o editor entende", () => {
  const text = draftFromSubmission({
    title: "Fóssil *A*", equation_latex: "N'=-kN", theory_md: "Separável.",
    steps_md: "$$N=100e^{-kt}$$", params_json: {},
  } as unknown as Submission);
  const types = markdownToDoc(text).content?.map((node) => node.type);
  expect(types).toEqual(["heading", "blockMath", "paragraph", "blockMath"]);
});

const saved: Notebook[] = [];
beforeEach(() => {
  saved.length = 0;
  vi.stubGlobal("fetch", async (_: string, init: RequestInit = {}) => {
    const body = JSON.parse(String(init.body)) as Notebook & { base: string };
    saved.push(body);
    return Response.json({ ...notebook, ...body, updated_at: `v${saved.length}` });
  });
});

it("salva sozinho, partindo sempre da última versão gravada", async () => {
  render(<NotebookEditor user={user} initial={notebook} onBack={vi.fn()} onOpen={vi.fn()} />);
  const field = screen.getByRole("textbox", { name: "Introdução" });
  await userEvent.type(field, " Mais.");
  expect(screen.getByText("Salvando…")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText("Salvo")).toBeInTheDocument(), { timeout: 4000 });
  await userEvent.click(screen.getByLabelText(/Deixar o professor de EDO I ler/));
  await waitFor(() => expect(saved).toHaveLength(2), { timeout: 4000 });
  expect(saved.map((s) => (s as unknown as { base: string }).base)).toEqual([notebook.updated_at, "v1"]);
  expect(saved[1]?.shared).toBe(true);
  expect(saved[1]?.content.sections.introduction).toContain("Mais.");
}, 12_000);

it("grava o que falta ao sair da tela", async () => {
  const view = render(
    <NotebookEditor user={user} initial={notebook} onBack={vi.fn()} onOpen={vi.fn()} />,
  );
  await userEvent.type(screen.getByRole("textbox", { name: "Introdução" }), "!");
  view.unmount();
  await waitFor(() => expect(saved).toHaveLength(1));
});

it("leva ao LaTeX letras gregas, símbolos e acentos somados como comandos", () => {
  expect(escapeLatex("α ≤ ∞ em ℝ")).toBe(
    String.raw`\ensuremath{\alpha} \ensuremath{\leq} \ensuremath{\infty} em \ensuremath{\mathbb{R}}`,
  );
  expect(escapeLatex("a₀ e⁻ⁿ −1")).toBe(
    String.raw`a\textsubscript{0} e\textsuperscript{\ensuremath{-}}\textsuperscript{n} \ensuremath{-}1`,
  );
  expect(escapeLatex("Nguyễn, Lệ")).toBe(String.raw`Nguy\~{\^{e}}n, L\d{\^{e}}`);
  // Estes o pdflatex já conhece; um acento solto se junta à letra.
  expect(escapeLatex("Dvořák, “x²” – ac\u0327a\u0303o")).toBe("Dvořák, “x²” – ação");
});

describe("lista de cadernos", () => {
  const ref = (change: Partial<NotebookRef>): NotebookRef => ({ ...notebook, ...change });
  let created: unknown;
  let ofAna: NotebookRef[];
  /** O que a turma compartilhou com a professora. */
  let ofClass: NotebookRef[];

  /** A barra carrega os cadernos da pessoa e os passa à lista. */
  function List({ user: person, classroom }: { user: User; classroom: Classroom | null }) {
    const mine = useResource("notebooks:mine", listMyNotebooks);
    return <Notebooks user={person} classroom={classroom} mine={mine} />;
  }

  beforeEach(() => {
    created = null;
    ofAna = [ref({ title: "Fóssil", classroom: null }), ref({ id: "m", title: "Lago", shared: true })];
    ofClass = [ref({ id: "x", title: "Da Ana", shared: true })];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit = {}) => {
      if (input.endsWith("/feedback/read")) {
        ofAna = ofAna.map((item) => ({ ...item, feedback_unread: false }));
        return new Response(null, { status: 204 });
      }
      if (/\/notebooks\/\w+$/.test(input)) {
        const item = ofAna.find(({ id }) => input.endsWith(`/${id}`));
        return Response.json({ ...notebook, ...item, feedback: "Cite Zill." });
      }
      if (init.method === "POST") {
        created = JSON.parse(String(init.body));
        return Response.json({ ...notebook, title: "Novo", classroom: null }, { status: 201 });
      }
      return Response.json(input.endsWith("/classrooms/c/notebooks") ? ofClass : ofAna);
    });
  });

  it("abre e começa cadernos sem estar em nenhuma turma", async () => {
    render(<List user={user} classroom={null} />);
    const mine = screen.getByRole("region", { name: "Seus trabalhos" });
    expect(await within(mine).findByText(/^Sem turma, alterado em/)).toBeInTheDocument();
    expect(within(mine).getByText(/^EDO I, .*compartilhado com o professor$/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Compartilhados/ })).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText("Título do novo trabalho"), "Novo");
    await userEvent.click(screen.getByRole("button", { name: "Começar um trabalho" }));
    expect(await screen.findByText(/não está em nenhuma turma: só você o lê/)).toBeInTheDocument();
    expect(created).toEqual({ title: "Novo", classroom_id: null });
    expect(screen.queryByLabelText(/Deixar o professor/)).not.toBeInTheDocument();
  });

  it("separa os trabalhos do professor dos que a turma compartilhou", async () => {
    const helena = { ...user, id: "p", role: "PROFESSOR" } as User;
    const classroom = { id: "c", title: "EDO I", professor: helena } as unknown as Classroom;
    render(<List user={helena} classroom={classroom} />);
    const shared = screen.getByRole("region", { name: "Compartilhados com você em EDO I" });
    expect(await within(shared).findByText(/^De Ana, alterado em/)).toBeInTheDocument();
    expect(within(shared).queryByText("Lago")).not.toBeInTheDocument();
  });

  it("aponta a devolutiva nova até o autor abri-la", async () => {
    const given = { feedback_at: "2026-12-23T13:00:00Z", feedback_unread: true };
    ofAna = [ref({ title: "Fóssil", shared: true, ...given }), ref({ id: "m", title: "Lago" })];
    render(<List user={user} classroom={null} />);
    expect(await screen.findByText("Nova devolutiva")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Abrir Fóssil" }));
    await userEvent.click(await screen.findByRole("button", { name: /^Devolutiva do professor\s*Nova$/ }));
    expect(await screen.findByText("Cite Zill.")).toBeInTheDocument();
    const read = { name: /^Devolutiva do professor\s*Preenchida$/ };
    expect(await screen.findByRole("button", read)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cadernos" }));
    await screen.findByRole("button", { name: "Abrir Fóssil" });
    expect(screen.queryByText("Nova devolutiva")).not.toBeInTheDocument();
  });

  it("mostra ao professor o que mudou desde a devolutiva dele", async () => {
    const given = { shared: true, feedback_at: "2026-12-23T13:00:00Z" };
    ofClass = [
      ref({ id: "x", title: "Sem retorno", shared: true }),
      ref({ id: "y", title: "Reescrito", ...given, changed_since_feedback: true }),
      ref({ id: "z", title: "Em dia", ...given }),
    ];
    const helena = { ...user, id: "p", role: "PROFESSOR" } as User;
    const classroom = { id: "c", title: "EDO I", professor: helena } as unknown as Classroom;
    render(<List user={helena} classroom={classroom} />);
    const row = async (title: string) =>
      (await screen.findByRole("button", { name: `Abrir ${title}` })).closest("li");
    expect(await row("Sem retorno")).toHaveTextContent("Sem devolutiva");
    expect(await row("Reescrito")).toHaveTextContent("Mudou depois da sua devolutiva");
    expect(await row("Em dia")).not.toHaveTextContent(/devolutiva/i);
  });
});

