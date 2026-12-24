import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it, vi } from "vitest";

import type { Notebook, NotebookContent, Person } from "../api/notebooks";
import { Authorship } from "./Authorship";
import { ANONYMOUS, bylineOf, bylineText } from "./authorship";
import { notebookToLatex } from "./latex";
import { canonical, restoreWork, workToMarkdown } from "./work";

const person = (name: string, institution = "", email = ""): Person => ({
  name,
  institution,
  email,
});
const notebook = (change: Partial<NotebookContent> = {}) =>
  ({
    title: "Datação",
    shared: false,
    author: { id: "s", name: "Ana Lima" },
    content: {
      authors: [],
      advisors: [],
      sections: { introduction: "Texto." },
      references: [],
      figures: [],
      ...change,
    },
  }) as unknown as Notebook;
const lines = (change: Partial<NotebookContent>) => bylineText(bylineOf(notebook(change)));

it("sem nada registrado, assina quem escreve", () => {
  expect(lines({})).toEqual(["Ana Lima"]);
  // Linha acrescentada e ainda em branco não vira um autor sem nome.
  expect(lines({ authors: [person("Ana Lima"), person("  ")] })).toEqual(["Ana Lima"]);
});

it("mantém a ordem e numera as instituições só quando há dúvida", () => {
  const authors = [
    person("Bruno Reis", "Escola A", "bruno@example.com"),
    person("Ana Lima", "Escola A"),
  ];
  expect(lines({ authors })).toEqual(["Bruno Reis, Ana Lima", "Escola A", "bruno@example.com"]);
  const advisors = [person("Helena Duarte", "Instituto B", "helena@example.com")];
  expect(lines({ authors, advisors })).toEqual([
    "Bruno Reis¹, Ana Lima¹",
    "Orientação: Helena Duarte²",
    "¹ Escola A",
    "² Instituto B",
    "bruno@example.com, helena@example.com",
  ]);
  // Quem não informou não pode parecer da instituição do outro.
  expect(lines({ authors, advisors: [person("Helena Duarte")] })).toEqual([
    "Bruno Reis¹, Ana Lima¹",
    "Orientação: Helena Duarte",
    "¹ Escola A",
    "bruno@example.com",
  ]);
  const many = Array.from({ length: 11 }, (_, i) => person(`P${i + 1}`, `Escola ${i + 1}`));
  expect(lines({ authors: many })[0]).toMatch(/P9⁹, P10¹⁰, P11¹¹$/);
});

it("leva a autoria ao LaTeX, com o texto escapado", () => {
  const source = notebookToLatex(
    notebook({
      authors: [person("Ana Lima", "Ciência & Tecnologia", "ana_lima@example.com")],
      advisors: [person("Helena Nguyễn", "Instituto B")],
    }),
  );
  expect(source).toContain(
    String.raw`\author{\parbox{0.9\textwidth}{\centering
Ana Lima\textsuperscript{1}\\
Orientação: Helena Nguy\~{\^{e}}n\textsuperscript{2}\\[4pt]
\small \textsuperscript{1}Ciência \& Tecnologia\\
\textsuperscript{2}Instituto B\\
\texttt{ana\_lima@example.com}}}`,
  );
  expect(notebookToLatex(notebook())).toContain("\\author{Ana Lima}");
  const blind = notebookToLatex(notebook({ authors: [person("Ana Lima", "Escola A")] }), ANONYMOUS);
  expect(blind).toContain("\\author{}");
  expect(blind).not.toMatch(/Ana|Escola/);
});

it("mudar a autoria conta como mudança, e uma cópia antiga ainda abre", () => {
  const { title, content, shared } = notebook({ authors: [person("Ana Lima")] });
  const work = { title, content, shared };
  const changed = { ...work, content: { ...content, authors: [person("Ana Lima", "Escola A")] } };
  expect(canonical(changed)).not.toBe(canonical(work));
  expect(canonical({ ...work, content: { ...content, authors: [person("Ana Lima ")] } })).toBe(
    canonical(work),
  );
  const { authors: _, advisors: __, ...old } = content;
  expect(restoreWork({ title, shared, content: old })?.content).toMatchObject({
    authors: [],
    advisors: [],
    sections: { introduction: "Texto." },
  });
  expect(workToMarkdown(changed)).toMatch(/^# Datação\n\nAna Lima\n\nEscola A\n\n## Introdução/);
});

it("acrescenta, ordena e tira autores", async () => {
  const saved = vi.fn();
  function Page() {
    const [content, setContent] = useState(notebook().content);
    return (
      <Authorship
        notebook={{ ...notebook(), content }}
        onChange={(next) => {
          saved(next);
          setContent({ ...content, ...next });
        }}
        anonymous={false}
        onAnonymous={vi.fn()}
      />
    );
  }
  render(<Page />);
  // O nome da conta já vem escrito; nada é gravado até a pessoa mudar algo.
  expect(screen.getByLabelText("Nome do autor 1")).toHaveValue("Ana Lima");
  expect(saved).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /^Tirar o autor/ })).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Instituição do autor 1"), "Escola A");
  await userEvent.click(screen.getByRole("button", { name: "Acrescentar autor" }));
  expect(screen.getByLabelText("Instituição do autor 2")).toHaveValue("Escola A");
  await userEvent.type(screen.getByLabelText("Nome do autor 2"), "Bruno");
  await userEvent.click(screen.getByRole("button", { name: "Subir o autor 2" }));
  expect(saved).toHaveBeenLastCalledWith({
    authors: [person("Bruno", "Escola A"), person("Ana Lima", "Escola A")],
  });
  await userEvent.click(screen.getByRole("button", { name: "Tirar o autor 1" }));
  expect(saved).toHaveBeenLastCalledWith({ authors: [person("Ana Lima", "Escola A")] });
  await userEvent.click(screen.getByRole("button", { name: "Acrescentar orientador" }));
  await userEvent.type(screen.getByLabelText("Nome do orientador 1"), "Helena");
  expect(saved).toHaveBeenLastCalledWith({ advisors: [person("Helena")] });
});

it("quem só lê vê a assinatura, sem campos", () => {
  const signed = notebook({ authors: [person("Ana Lima", "Escola A")] });
  render(<Authorship notebook={signed} onChange={null} anonymous={false} onAnonymous={vi.fn()} />);
  expect(screen.getByText("Escola A")).toBeInTheDocument();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});
