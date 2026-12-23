import type { Notebook, NotebookContent } from "../api/notebooks";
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

/** O servidor apara espaços e omite partes vazias: isso não torna dois textos diferentes. */
const canonical = ({ title, content, shared }: Work) =>
  JSON.stringify([
    title.trim(),
    shared,
    SECTIONS.map(({ id }) => content.sections[id] ?? ""),
    content.references.map((reference) => reference.trim()),
    content.figures.map(({ graph_id, caption }) => [graph_id, caption.trim()]),
  ]);

export const sameWork = (a: Work, b: Work) => canonical(a) === canonical(b);

/** Resumo curto de um texto, para reconhecê-lo depois sem guardá-lo inteiro. */
export function fingerprint(work: Work): string {
  const text = canonical(work);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 2_654_435_761);
    b = Math.imul(b ^ text.charCodeAt(i), 1_597_334_677);
  }
  return [text.length, a >>> 0, b >>> 0].join("-");
}

/** O texto inteiro em Markdown, para guardar em outro lugar. */
export function workToMarkdown({ title, content }: Work): string {
  const parts = SECTIONS.flatMap(({ id, title: name }) => {
    const text = content.sections[id]?.trim();
    return text ? [`## ${name}\n\n${text}`] : [];
  });
  if (content.references.length > 0) parts.push(`## Referências\n\n${content.references.join("\n\n")}`);
  return [`# ${title}`, ...parts].join("\n\n");
}

/** Cópia no navegador do que ainda não chegou ao servidor. */
export interface LocalCopy {
  /** Versão do servidor de que o texto partiu. */
  base: string;
  work: Work;
  /** Resumos dos textos enviados e não confirmados: um deles pode estar no servidor. */
  sent: string[];
}

const prefix = (userId: string, notebookId: string) => `verhulst.notebook.${userId}.${notebookId}.`;

/** Cada aba guarda a sua cópia: salvar em uma não apaga o texto que ficou na outra. */
export const newCopyKey = (userId: string, notebookId: string) =>
  `${prefix(userId, notebookId)}${Date.now()}`;

export const copyKeys = (userId: string, notebookId: string) =>
  Object.keys(localStorage).filter((key) => key.startsWith(prefix(userId, notebookId)));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function restoreCopy(value: unknown): LocalCopy | null {
  if (!isRecord(value) || typeof value["base"] !== "string" || !Array.isArray(value["sent"])) return null;
  if (!isRecord(value["work"])) return null;
  const { title, shared, content } = value["work"];
  if (typeof title !== "string" || typeof shared !== "boolean" || !isRecord(content)) return null;
  const { sections, references, figures } = content;
  if (!isRecord(sections) || !Array.isArray(references) || !Array.isArray(figures)) return null;
  // O conteúdo foi escrito por esta mesma tela; o servidor o valida de novo ao salvar.
  return value as unknown as LocalCopy;
}
