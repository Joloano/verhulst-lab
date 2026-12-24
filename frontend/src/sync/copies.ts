import { useCallback, useEffect, useRef } from "react";

const SAVE_DELAY = 500;

/** Cópia neste navegador do que ainda não chegou ao servidor. */
export interface LocalCopy<W> {
  /** Versão do servidor de que o trabalho partiu; `null` se não havia nenhuma. */
  base: string | null;
  work: W;
  /** Resumos do que foi enviado e não confirmado: um deles pode estar no servidor. */
  sent: string[];
}

/** Cada aba guarda a sua: salvar em uma não apaga o que ficou na outra. */
export const newCopyKey = (prefix: string) => `${prefix}${Date.now()}`;

export const copyKeys = (prefix: string) =>
  Object.keys(localStorage).filter((key) => key.startsWith(prefix));

/** Conteúdo inválido é tratado como inexistente. */
export function readCopy<W>(
  key: string,
  restore: (value: unknown) => W | null,
): LocalCopy<W> | null {
  let value: unknown;
  try {
    value = JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { base, work, sent } = value as Record<string, unknown>;
  if ((base !== null && typeof base !== "string") || !Array.isArray(sent)) return null;
  const restored = restore(work);
  return restored && { base, work: restored, sent: sent as string[] };
}

/** Resumo curto de um texto, para reconhecê-lo depois sem guardá-lo inteiro. */
export function fingerprint(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    a = Math.imul(a ^ text.charCodeAt(i), 2_654_435_761);
    b = Math.imul(b ^ text.charCodeAt(i), 1_597_334_677);
  }
  return [text.length, a >>> 0, b >>> 0].join("-");
}

/**
 * Guarda a cópia neste navegador logo depois de cada mudança e ao sair da tela; com `null`, a
 * apaga. Devolve a função que a apaga na hora.
 */
export function useLocalCopy(key: string | null, copy: LocalCopy<unknown> | null): () => void {
  const text = copy && JSON.stringify(copy);
  const latest = useRef({ key, text });
  /** O que já está guardado, ou o que veio na abertura. */
  const saved = useRef(text);
  useEffect(() => {
    latest.current = { key, text };
  });

  const save = useCallback(() => {
    const now = latest.current;
    if (now.key === null || now.text === saved.current) return;
    try {
      if (now.text === null) localStorage.removeItem(now.key);
      else localStorage.setItem(now.key, now.text);
      saved.current = now.text;
    } catch {
      // Armazenamento cheio ou bloqueado: o trabalho segue na tela, só não é recuperável.
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(save, SAVE_DELAY);
    return () => clearTimeout(timer);
  }, [save, text]);

  useEffect(() => {
    // O celular descarta abas em segundo plano sem outro aviso.
    const hide = () => document.visibilityState === "hidden" && save();
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", hide);
      save();
    };
  }, [save]);

  return useCallback(() => {
    const now = latest.current;
    if (now.key !== null) localStorage.removeItem(now.key);
    // Nada mais a guardar até a próxima mudança.
    saved.current = now.text;
  }, []);
}
