import type { Notebook, NotebookContent, Person } from "../api/notebooks";

export interface Signature {
  name: string;
  /** Número da instituição na lista; nulo quando não há dúvida de qual é. */
  mark: number | null;
}

/** O que aparece abaixo do título, já em ordem. */
export interface Byline {
  authors: Signature[];
  advisors: Signature[];
  institutions: string[];
  emails: string[];
}

/** Para eventos e revistas que avaliam sem saber quem escreveu. */
export const ANONYMOUS: Byline = { authors: [], advisors: [], institutions: [], emails: [] };

const trimmed = ({ name, institution, email }: Person): Person => ({
  name: name.trim(),
  institution: institution.trim(),
  email: email.trim(),
});
const named = (people: readonly Person[]) => people.map(trimmed).filter(({ name }) => name);

interface Signed {
  author: Pick<Notebook["author"], "name">;
  content: NotebookContent;
}

/** O caderno sem autores registrados é de quem o escreve. */
export const authorsOf = ({ author, content }: Signed): Person[] =>
  content.authors.length > 0
    ? content.authors
    : [{ name: author.name, institution: "", email: "" }];

export function bylineOf(notebook: Signed): Byline {
  const authors = named(authorsOf(notebook));
  const advisors = named(notebook.content.advisors);
  const people = [...authors, ...advisors];
  const institutions = [...new Set(people.map((p) => p.institution).filter(Boolean))];
  // Com uma só instituição, comum a todos, o número não diz nada.
  const isShared = institutions.length < 2 && people.every((p) => p.institution);
  const sign = ({ name, institution }: Person): Signature => ({
    name,
    mark: institution && !isShared ? institutions.indexOf(institution) + 1 : null,
  });
  return {
    authors: authors.map(sign),
    advisors: advisors.map(sign),
    institutions,
    emails: people.map((p) => p.email).filter(Boolean),
  };
}

const DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
export const superscript = (mark: number) =>
  Array.from(String(mark), (digit) => DIGITS[Number(digit)]).join("");

/** Se as instituições precisam do número que aparece nos nomes. */
export const isNumbered = ({ authors, advisors }: Byline) =>
  [...authors, ...advisors].some(({ mark }) => mark !== null);

/** Linhas de texto simples, para o PDF, a tela de leitura e a cópia do caderno. */
export function bylineText(byline: Byline): string[] {
  const names = (people: Signature[]) =>
    people.map(({ name, mark }) => name + (mark ? superscript(mark) : "")).join(", ");
  const { authors, advisors, institutions, emails } = byline;
  const numbered = isNumbered(byline);
  return [
    names(authors),
    advisors.length > 0 ? `Orientação: ${names(advisors)}` : "",
    ...institutions.map((name, i) => (numbered ? `${superscript(i + 1)} ${name}` : name)),
    emails.join(", "),
  ].filter(Boolean);
}
