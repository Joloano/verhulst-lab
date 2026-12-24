import type { Notebook, NotebookContent, Person } from "../api/notebooks";
import { copyKeys as keysOf } from "../sync/copies";
import { bylineOf, bylineText } from "./authorship";
import { SECTIONS } from "./structure";

/** O que o autor edita, e o que se grava de cada vez. */
export type Work = Pick<Notebook, "title" | "content" | "shared">;

export const workOf = ({ title, content, shared }: Notebook): Work => ({ title, content, shared });

/** Tamanho aceito pelo servidor em cada parte. */
export const SECTION_LIMIT = 20_000;
/** A partir daqui, vale avisar quanto falta. */
export const SECTION_WARNING = 0.9 * SECTION_LIMIT;

/** Partes que passaram do tamanho e por quanto. */
export const oversized = ({ sections }: NotebookContent) =>
  SECTIONS.flatMap(({ id, title }) => {
    const excess = (sections[id]?.length ?? 0) - SECTION_LIMIT;
    return excess > 0 ? [{ id, title, excess }] : [];
  });

/** Uma parte grande demais não impede de salvar as outras: ela segue com o último texto salvo. */
export function withinLimits(work: Work, saved: Work): Work {
  const sections = { ...work.content.sections };
  for (const { id } of oversized(work.content)) sections[id] = saved.content.sections[id] ?? "";
  return { ...work, content: { ...work.content, sections } };
}

const signatures = (people: readonly Person[]) =>
  people.map(({ name, institution, email }) => [name.trim(), institution.trim(), email.trim()]);

/** O servidor apara espaços e omite partes vazias: isso não torna dois textos diferentes. */
export const canonical = ({ title, content, shared }: Work) =>
  JSON.stringify([
    title.trim(),
    shared,
    SECTIONS.map(({ id }) => content.sections[id] ?? ""),
    content.references.map((reference) => reference.trim()),
    content.figures.map(({ graph_id, caption }) => [graph_id, caption.trim()]),
    signatures(content.authors),
    signatures(content.advisors),
  ]);

/** O texto inteiro em Markdown, para guardar em outro lugar. */
export function workToMarkdown({ title, content }: Work): string {
  const parts = SECTIONS.flatMap(({ id, title: name }) => {
    const text = content.sections[id]?.trim();
    return text ? [`## ${name}\n\n${text}`] : [];
  });
  if (content.references.length > 0) parts.push(`## Referências\n\n${content.references.join("\n\n")}`);
  // Sem autores registrados, não há o que guardar: o nome é o da conta.
  const byline = bylineText(bylineOf({ author: { name: "" }, content }));
  return [`# ${title}`, ...byline, ...parts].join("\n\n");
}

export const copyPrefix = (userId: string, notebookId: string) =>
  `verhulst.notebook.${userId}.${notebookId}.`;

export const copyKeys = (userId: string, notebookId: string) =>
  keysOf(copyPrefix(userId, notebookId));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Lê o trabalho de uma cópia deste navegador. */
export function restoreWork(value: unknown): Work | null {
  if (!isRecord(value)) return null;
  const { title, shared, content } = value;
  if (typeof title !== "string" || typeof shared !== "boolean" || !isRecord(content)) return null;
  const { sections, references, figures } = content;
  if (!isRecord(sections) || !Array.isArray(references) || !Array.isArray(figures)) return null;
  // O conteúdo foi escrito por esta mesma tela; o servidor o valida de novo ao salvar. As cópias
  // feitas antes de existir a parte de autoria não a trazem.
  const complete = { authors: [], advisors: [], ...content };
  return { title, shared, content: complete as unknown as NotebookContent };
}
