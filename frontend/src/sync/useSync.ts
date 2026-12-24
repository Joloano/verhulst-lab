import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { beforeSignOut } from "../api/account";
import { ApiError, errorMessage } from "../api/client";
import { notify } from "../ui/toast";
import { copyKeys, fingerprint, newCopyKey, readCopy, useLocalCopy } from "./copies";

const SAVE_DELAY = 1_500;
/** Espera entre as tentativas quando o servidor não responde. */
const RETRY_DELAYS = [5_000, 10_000, 20_000, 40_000, 60_000];

/** O que o servidor tem, e desde quando; sem versão, ele ainda não tem nada. */
export interface Version<W> {
  version: string | null;
  work: W;
}

/** Onde um trabalho é guardado e como comparar duas versões dele. */
export interface Store<W> {
  /** Começo das chaves das cópias neste navegador. */
  prefix: string;
  load: () => Promise<Version<W>>;
  /** Grava por cima de `base` e devolve a nova versão. Se outra já tomou o lugar dela, dá 409. */
  save: (work: W, base: string | null) => Promise<string | null>;
  /** Iguais neste texto, dois trabalhos são o mesmo, e nada há a gravar. */
  canonical: (work: W) => string;
  restore: (value: unknown) => W | null;
  /** O que dá para gravar já, quando uma parte não pode ir. */
  fit?: (work: W, saved: W) => W;
}

export type SyncState<W> =
  | { kind: "idle" }
  /** Sem resposta do servidor: a gravação é tentada de novo sozinha. */
  | { kind: "retrying"; attempt: number }
  /** O servidor recusou, e insistir não mudaria a resposta. */
  | { kind: "refused"; message: string }
  /** Outra aba ou aparelho gravou antes. */
  | { kind: "conflict"; theirs: Version<W> };

const IDLE = { kind: "idle" } as const;

/** Sem uma resposta inteira do servidor, vale insistir. Ele pode até ter gravado. */
const isUnanswered = (error: unknown) =>
  !(error instanceof ApiError) || [0, 408, 429].includes(error.status) || error.status >= 500;

interface Session<W> {
  /** Última versão do servidor em que a tela se baseia. */
  confirmed: Version<W>;
  /** Resumos do que saiu daqui e o servidor pode ter gravado sem que a resposta chegasse. */
  sent: string[];
  state: SyncState<W>;
  /** O que está na tela veio de uma cópia guardada neste navegador. */
  recovered: boolean;
}

/** Ponto de partida da tela: o que está no servidor ou uma cópia que não chegou a ele. */
export interface Opened<W> {
  key: string | null;
  work: W;
  session: Session<W>;
}

/** Para quem não guarda nada, como fora de uma turma. */
export const unsaved = <W>(work: W): Opened<W> => ({
  key: null,
  work,
  session: { confirmed: { version: null, work }, sent: [], state: IDLE, recovered: false },
});

/** Cópias de trabalhos abertos nesta aba, que ela mesma envia. */
export const openKeys = new Set<string>();

/**
 * Escolhe entre o servidor e as cópias deste navegador. Sem resposta dele, `server` traz só o
 * ponto de partida, e vale a versão que a cópia conhecia.
 */
export function open<W>(store: Store<W>, server: Version<W>, answered = true): Opened<W> {
  const onServer = fingerprint(store.canonical(server.work));
  const copies = copyKeys(store.prefix).flatMap((key) => {
    const copy = readCopy(key, store.restore);
    if (copy && store.canonical(copy.work) !== store.canonical(server.work)) {
      // O que está no servidor é de onde a cópia partiu, ou algo que ela mesma enviou.
      const isCurrent = !answered || copy.base === server.version || copy.sent.includes(onServer);
      return [{ key, copy, isCurrent }];
    }
    localStorage.removeItem(key);
    return [];
  });
  const found = copies.find(({ isCurrent }) => isCurrent) ?? copies[0];
  if (!found) {
    const session = { confirmed: server, sent: [], state: IDLE, recovered: false };
    return { key: newCopyKey(store.prefix), work: server.work, session };
  }
  const { key, copy, isCurrent } = found;
  return {
    key,
    work: copy.work,
    session: {
      // Se o servidor mudou desde então, manter a versão antiga impede de gravar por cima.
      confirmed: { version: isCurrent && answered ? server.version : copy.base, work: server.work },
      sent: [...copy.sent, fingerprint(store.canonical(copy.work))],
      state: isCurrent ? IDLE : { kind: "conflict", theirs: server },
      recovered: isCurrent,
    },
  };
}

/**
 * Salva sozinho o que está na tela, um pedido por vez, sempre com a versão mais recente. O que não
 * chegou ao servidor fica guardado neste navegador e volta ao reabrir.
 *
 * `leftover` é o aviso de que algo ficou só neste navegador. Sem `store`, nada é guardado.
 */
export function useSync<W>(store: Store<W> | null, opened: Opened<W>, work: W, leftover: string) {
  const [session, setSession] = useState<Session<W>>(() => {
    const { confirmed } = opened.session;
    // Aberto do servidor, o que a tela mostra primeiro é o que ele tem.
    return confirmed.work === opened.work
      ? { ...opened.session, confirmed: { ...confirmed, work } }
      : opened.session;
  });
  // Cópias para o código assíncrono e para a saída da tela, que não esperam o próximo render.
  const latest = useRef(session);
  const shown = useRef({ store, work });
  useLayoutEffect(() => {
    shown.current = { store, work };
  });
  const update = useCallback((next: Partial<Session<W>>) => {
    latest.current = { ...latest.current, ...next };
    setSession(latest.current);
  }, []);

  const { confirmed, sent, state, recovered } = session;
  const text = store ? store.canonical(work) : "";
  const pending = store !== null && text !== store.canonical(confirmed.work);
  const clearCopy = useLocalCopy(
    store && opened.key,
    pending ? { base: confirmed.version, work, sent } : null,
  );

  const confirm = useCallback(
    (version: string | null, saved: W) => {
      update({ confirmed: { version, work: saved }, sent: [], state: IDLE });
      const now = shown.current;
      if (now.store?.canonical(now.work) === now.store?.canonical(saved)) clearCopy();
    },
    [clearCopy, update],
  );

  const running = useRef<Promise<boolean> | null>(null);
  const attempt = useCallback(
    async (to: Store<W>, payload: W): Promise<boolean> => {
      const { confirmed: from, sent: before } = latest.current;
      update({ sent: [...new Set([...before, fingerprint(to.canonical(payload))])] });
      try {
        confirm(await to.save(payload, from.version), payload);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          const theirs = await to.load().catch(() => null);
          if (theirs && latest.current.sent.includes(fingerprint(to.canonical(theirs.work)))) {
            // Saiu daqui, e a resposta se perdeu.
            confirm(theirs.version, theirs.work);
            return to.canonical(theirs.work) === to.canonical(payload) || attempt(to, payload);
          }
          if (theirs?.version !== from.version) {
            update({
              state: theirs ? { kind: "conflict", theirs } : { kind: "retrying", attempt: 0 },
            });
            return false;
          }
          // Ninguém gravou antes: a recusa é por outro motivo, como a turma arquivada.
        } else if (isUnanswered(error)) {
          const { state: last } = latest.current;
          const count = last.kind === "retrying" ? last.attempt + 1 : 0;
          update({ state: { kind: "retrying", attempt: count } });
          return false;
        }
        update({ state: { kind: "refused", message: errorMessage(error) } });
        return false;
      }
    },
    [confirm, update],
  );

  /** O trabalho desta tela terminou, e é isto que fica no lugar dele. */
  const finished = useRef<{ work: W } | null>(null);

  /** Grava já o que falta. Verdadeiro se tudo o que está na tela ficou salvo. */
  const flush = useCallback(async (): Promise<boolean> => {
    while (running.current) await running.current;
    const { store: to, work: onScreen } = shown.current;
    const now = latest.current;
    if (to === null) return true;
    if (now.state.kind === "conflict") return false;
    const current = finished.current?.work ?? onScreen;
    const payload = to.fit?.(current, now.confirmed.work) ?? current;
    if (to.canonical(payload) === to.canonical(now.confirmed.work)) {
      // O que faltava salvar foi desfeito: a próxima mudança volta ao ritmo normal.
      update({ state: IDLE });
    } else {
      running.current = attempt(to, payload).finally(() => {
        running.current = null;
      });
      if (!(await running.current)) return false;
    }
    if (finished.current) clearCopy();
    return to.canonical(payload) === to.canonical(current);
  }, [attempt, clearCopy, update]);

  const seen = useRef(text);
  useEffect(() => {
    if (seen.current === text) return;
    seen.current = text;
    const { state: now } = latest.current;
    // Uma recusa pode ter sido por algo que acabou de mudar.
    update({ recovered: false, state: now.kind === "refused" ? IDLE : now });
  }, [text, update]);

  useEffect(() => {
    if (!pending || state.kind !== "idle") return;
    const timer = setTimeout(() => void flush(), SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [pending, flush, text, state]);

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

  // Sem a sessão, a última frase ficaria só neste navegador, que pode ser o do laboratório.
  useEffect(() => beforeSignOut(flush), [flush]);

  const { key } = opened;
  useEffect(() => {
    if (key === null) return;
    openKeys.add(key);
    return () => void openKeys.delete(key);
  }, [key]);

  // Sair da tela antes do tempo não pode perder a última frase.
  useEffect(
    () => () => {
      void flush().then((saved) => {
        if (!saved) notify(leftover);
      });
    },
    [flush, leftover],
  );

  /** A tela passa a mostrar esta versão, e o que havia nela é abandonado. */
  const adopt = useCallback(
    (version: Version<W>) => {
      shown.current = { ...shown.current, work: version.work };
      confirm(version.version, version.work);
    },
    [confirm],
  );

  /** Em um conflito, fica com o que está na tela, por cima do que o servidor tem. */
  const overwrite = useCallback(() => {
    const { state: now } = latest.current;
    if (now.kind !== "conflict") return;
    update({ confirmed: now.theirs, sent: [], state: IDLE });
    void flush();
  }, [flush, update]);

  /** Abandona o que está na tela: o servidor fica como está, e nada mais é gravado. */
  const abandon = useCallback(
    (version: Version<W>) => {
      finished.current = { work: version.work };
      adopt(version);
    },
    [adopt],
  );

  /** Encerra o trabalho: o servidor fica com `last`, e nada mais é gravado. */
  const finish = useCallback(
    (last: W) => {
      const { state: now } = latest.current;
      if (now.kind === "conflict") return abandon(now.theirs);
      finished.current = { work: last };
      void flush();
    },
    [abandon, flush],
  );

  return { state, pending, recovered, confirmed, flush, adopt, overwrite, abandon, finish };
}
