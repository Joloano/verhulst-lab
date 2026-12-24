import { ApiError } from "../api/client";
import { fetchDraft, saveDraft } from "../api/drafts";
import { copyKeys, readCopy } from "../sync/copies";
import { open, openKeys, type Opened, type Store } from "../sync/useSync";

/** Um rascunho por pessoa, turma e trabalho. */
export interface DraftPlace {
  userId: string;
  classroomId: string;
  /** De onde o trabalho partiu: exercício, solução, gráfico ou estudo livre. */
  slot: string;
}

const prefixOf = (userId: string) => `verhulst.draft.${userId}.`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Texto de um trabalho que não depende da ordem dos campos. */
const canonical = (work: unknown) =>
  JSON.stringify(work, (_, value: unknown) =>
    isRecord(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );

export function draftStore<W>(
  { userId, classroomId, slot }: DraftPlace,
  /** Igual a isto, não há rascunho a guardar. */
  start: W,
  restore: (value: unknown) => W | null,
): Store<W> {
  return {
    prefix: `${prefixOf(userId)}${classroomId}.${slot}.`,
    canonical,
    restore,
    load: async () => {
      const { content, version } = await fetchDraft(classroomId, slot);
      return { version, work: (content && restore(JSON.parse(content))) || start };
    },
    save: async (work, base) => {
      const content = canonical(work) === canonical(start) ? null : JSON.stringify(work);
      return (await saveDraft(classroomId, slot, content, base)).version;
    },
  };
}

/** Antes de o servidor guardar rascunhos, a chave não tinha o número da cópia nem a versão. */
function convertOldCopies() {
  for (const key of Object.keys(localStorage)) {
    const [app, kind, userId, classroomId, slot, stamp] = key.split(".");
    const isOld = app === "verhulst" && (kind === "draft" || kind === "field");
    if (!isOld || !userId || !slot || stamp !== undefined) continue;
    const work = localStorage.getItem(key) ?? "null";
    localStorage.setItem(
      `${prefixOf(userId)}${classroomId}.${slot}.0`,
      `{"base":null,"work":${work},"sent":[]}`,
    );
    localStorage.removeItem(key);
  }
}

/** Sem resposta do servidor, começa pelo que este navegador guardou. */
export async function openDraft<W>(store: Store<W>, start: W): Promise<Opened<W>> {
  convertOldCopies();
  const server = await store.load().catch(() => null);
  return open(store, server ?? { version: null, work: start }, server !== null);
}

/**
 * Ao sair da conta, envia também os trabalhos que não estão abertos. O que não couber mais em
 * nenhuma turma é apagado; o que o servidor não confirmar fica para a próxima entrada.
 */
export async function sendLeftovers(userId: string): Promise<void> {
  convertOldCopies();
  const prefix = prefixOf(userId);
  const closed = copyKeys(prefix).filter((key) => !openKeys.has(key));
  await Promise.all(
    closed.map(async (key) => {
      const [classroomId, slot] = key.slice(prefix.length).split(".");
      const copy = readCopy(key, (work) => (isRecord(work) ? work : null));
      try {
        if (copy && classroomId && slot) {
          await saveDraft(classroomId, slot, JSON.stringify(copy.work), copy.base);
        }
      } catch (error) {
        const isOut = error instanceof ApiError && [403, 404].includes(error.status);
        if (!isOut) return;
      }
      localStorage.removeItem(key);
    }),
  );
}
