import { useCallback, useEffect, useRef, useState } from "react";

import { beforeSignOut } from "../api/account";
import { ApiError, errorMessage } from "../api/client";
import { fetchNotebook, type Notebook, saveNotebook } from "../api/notebooks";
import { readDraft, useSavedDraft } from "../studio/draft";
import { notify } from "../ui/toast";
import {
  copyKeys,
  fingerprint,
  type LocalCopy,
  newCopyKey,
  oversized,
  restoreCopy,
  sameWork,
  withinLimits,
  type Work,
  workOf,
} from "./work";

const SAVE_DELAY = 1_500;
/** Espera entre as tentativas quando o servidor não responde. */
const RETRY_DELAYS = [5_000, 10_000, 20_000, 40_000, 60_000];

export type SaveState =
  | { kind: "idle" }
  /** Sem resposta do servidor: a gravação é tentada de novo sozinha. */
  | { kind: "retrying"; attempt: number }
  /** O servidor recusou, e insistir não mudaria a resposta. */
  | { kind: "refused"; message: string }
  /** Outra aba ou aparelho gravou antes. */
  | { kind: "conflict"; theirs: Notebook };

const IDLE: SaveState = { kind: "idle" };

/** Sem uma resposta inteira do servidor, vale insistir. Ele pode até ter gravado. */
const isUnanswered = (error: unknown) =>
  !(error instanceof ApiError) || [0, 408, 429].includes(error.status) || error.status >= 500;

interface Session {
  /** O que está na tela. */
  work: Work;
  /** Última versão do servidor em que este texto se baseia, e o que ela continha. */
  confirmed: { version: string; work: Work };
  /** Resumos dos textos daqui que o servidor pode ter gravado sem que a resposta chegasse. */
  sent: string[];
  state: SaveState;
  /** O texto da tela veio de uma cópia guardada neste navegador. */
  recovered: boolean;
}

/** Começa pelo que está no servidor ou por uma cópia que não chegou a ele. */
function open(userId: string, initial: Notebook): { key: string; session: Session } {
  const server = { version: initial.updated_at, work: workOf(initial) };
  const onServer = fingerprint(server.work);
  const copies = copyKeys(userId, initial.id).flatMap((key) => {
    const copy = readDraft(key, restoreCopy);
    if (copy && !sameWork(copy.work, server.work)) {
      // O que está no servidor é de onde a cópia partiu, ou um texto que ela mesma enviou.
      const isCurrent = copy.base === server.version || copy.sent.includes(onServer);
      return [{ key, copy, isCurrent }];
    }
    localStorage.removeItem(key);
    return [];
  });
  const found = copies.find(({ isCurrent }) => isCurrent) ?? copies[0];
  if (!found) {
    const session = { work: server.work, confirmed: server, sent: [], state: IDLE, recovered: false };
    return { key: newCopyKey(userId, initial.id), session };
  }
  const { key, copy, isCurrent } = found;
  return {
    key,
    session: {
      work: copy.work,
      // Se o caderno mudou desde então, manter a versão antiga impede de gravar por cima.
      confirmed: { version: isCurrent ? server.version : copy.base, work: server.work },
      sent: [...copy.sent, fingerprint(copy.work)],
      state: isCurrent ? IDLE : { kind: "conflict", theirs: initial },
      recovered: isCurrent,
    },
  };
}

/**
 * Salva sozinho, um pedido por vez, sempre com a versão mais recente. O que não chegou ao servidor
 * fica guardado neste navegador e volta ao reabrir o caderno.
 */
export function useAutosave(userId: string, initial: Notebook) {
  const [opened] = useState(() => open(userId, initial));
  const [session, setSession] = useState(opened.session);
  // Cópia para o código assíncrono e para a saída da tela, que não esperam o próximo render.
  const latest = useRef(session);
  const update = useCallback((next: Partial<Session>) => {
    latest.current = { ...latest.current, ...next };
    setSession(latest.current);
  }, []);

  const { work, confirmed, sent, state, recovered } = session;
  const pending = !sameWork(work, confirmed.work);
  const copy: LocalCopy = { base: confirmed.version, work, sent };
  const clearCopy = useSavedDraft(opened.key, copy, pending ? null : copy);

  const confirm = useCallback(
    (version: string, saved: Work) => {
      update({ confirmed: { version, work: saved }, sent: [], state: IDLE });
      if (sameWork(latest.current.work, saved)) clearCopy();
    },
    [clearCopy, update],
  );

  const running = useRef<Promise<boolean> | null>(null);
  const attempt = useCallback(
    async (payload: Work): Promise<boolean> => {
      const { confirmed: from, sent: before } = latest.current;
      update({ sent: [...new Set([...before, fingerprint(payload)])] });
      try {
        const saved = await saveNotebook(initial.id, payload, from.version);
        confirm(saved.updated_at, payload);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          const theirs = await fetchNotebook(initial.id).catch(() => null);
          const stored = theirs && workOf(theirs);
          if (stored && latest.current.sent.includes(fingerprint(stored))) {
            // Era um texto enviado daqui, cuja resposta se perdeu.
            confirm(theirs.updated_at, stored);
            return sameWork(stored, payload) || attempt(payload);
          }
          update({ state: theirs ? { kind: "conflict", theirs } : { kind: "retrying", attempt: 0 } });
          return false;
        }
        if (isUnanswered(error)) {
          const { state: last } = latest.current;
          const count = last.kind === "retrying" ? last.attempt + 1 : 0;
          update({ state: { kind: "retrying", attempt: count } });
          return false;
        }
        update({ state: { kind: "refused", message: errorMessage(error) } });
        return false;
      }
    },
    [confirm, initial.id, update],
  );

  /** Grava já o que falta. Verdadeiro se tudo o que está na tela ficou salvo. */
  const flush = useCallback(async (): Promise<boolean> => {
    while (running.current) await running.current;
    const now = latest.current;
    if (now.state.kind === "conflict") return false;
    const payload = withinLimits(now.work, now.confirmed.work);
    if (sameWork(payload, now.confirmed.work)) {
      // O que faltava salvar foi desfeito: a próxima mudança volta ao ritmo normal.
      update({ state: IDLE });
    } else {
      running.current = attempt(payload).finally(() => {
        running.current = null;
      });
      if (!(await running.current)) return false;
    }
    return oversized(now.work.content).length === 0;
  }, [attempt, update]);

  useEffect(() => {
    if (!pending || state.kind !== "idle") return;
    const timer = setTimeout(() => void flush(), SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [pending, flush, work, state]);

  useEffect(() => {
    if (state.kind !== "retrying") return;
    const retry = () => void flush();
    const delay = RETRY_DELAYS[Math.min(state.attempt, RETRY_DELAYS.length - 1)];
    const timer = setTimeout(retry, delay);
    window.addEventListener("online", retry);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", retry);
    };
  }, [state, flush]);

  useEffect(() => {
    if (!pending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [pending]);

  // Sem a sessão, a última frase ficaria só neste navegador, que pode ser o do laboratório.
  useEffect(() => beforeSignOut(flush), [flush]);

  // Sair da tela antes do tempo não pode perder a última frase.
  useEffect(
    () => () => {
      void flush().then((saved) => {
        if (!saved) notify("O texto do caderno ficou guardado neste navegador, ainda sem salvar.");
      });
    },
    [flush],
  );

  const change = useCallback(
    (next: Partial<Work>) => {
      const now = latest.current;
      update({
        work: { ...now.work, ...next },
        // Uma recusa pode ter sido por algo que acabou de mudar.
        state: now.state.kind === "refused" ? IDLE : now.state,
        recovered: false,
      });
    },
    [update],
  );

  /** Volta ao texto que estava no servidor quando o caderno foi aberto. */
  const undoRecovery = useCallback(
    () => update({ work: workOf(initial), recovered: false }),
    [initial, update],
  );

  /** Em um conflito, abandona o texto da tela e fica com o que o servidor tem. */
  const takeTheirs = useCallback(() => {
    const { state: now } = latest.current;
    if (now.kind !== "conflict") return;
    const theirs = workOf(now.theirs);
    update({ work: theirs });
    confirm(now.theirs.updated_at, theirs);
  }, [confirm, update]);

  /** O texto da tela já foi para outro lugar: nada deste caderno fica por gravar. */
  const release = useCallback(() => {
    update({ work: latest.current.confirmed.work, state: IDLE });
    clearCopy();
  }, [clearCopy, update]);

  return { work, state, pending, recovered, change, flush, undoRecovery, takeTheirs, release };
}
