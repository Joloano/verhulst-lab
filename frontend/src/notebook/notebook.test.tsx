import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type { Classroom, Submission, User } from "../api/classrooms";
import type { Notebook } from "../api/notebooks";
import { markdownToDoc } from "../writing/richMarkdown";
import { draftFromSubmission } from "./fromSubmission";
import { markdownToLatex, notebookToLatex } from "./latex";
import { NotebookEditor } from "./NotebookEditor";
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
const classroom = { id: "c", title: "EDO", professor: { id: "p" } } as Classroom;
const [allevato = "", boyce = "", , , solin = "", zill = ""] = LIBRARY;
const notebook: Notebook = {
  id: "n", title: "Datação & decaimento", author: user, shared: false, feedback: "",
  updated_at: "2026-12-23T12:00:00Z",
  content: {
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
  render(<NotebookEditor user={user} classroom={classroom} initial={notebook} onBack={vi.fn()} />);
  const field = screen.getByRole("textbox", { name: "Introdução" });
  await userEvent.type(field, " Mais.");
  expect(screen.getByText("Salvando…")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByText("Salvo")).toBeInTheDocument(), { timeout: 4000 });
  await userEvent.click(screen.getByLabelText(/Deixar o professor ler/));
  await waitFor(() => expect(saved).toHaveLength(2), { timeout: 4000 });
  expect(saved.map((s) => (s as unknown as { base: string }).base)).toEqual([notebook.updated_at, "v1"]);
  expect(saved[1]?.shared).toBe(true);
  expect(saved[1]?.content.sections.introduction).toContain("Mais.");
}, 12_000);

it("grava o que falta ao sair da tela", async () => {
  const view = render(
    <NotebookEditor user={user} classroom={classroom} initial={notebook} onBack={vi.fn()} />,
  );
  await userEvent.type(screen.getByRole("textbox", { name: "Introdução" }), "!");
  view.unmount();
  await waitFor(() => expect(saved).toHaveLength(1));
});
