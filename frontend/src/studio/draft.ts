import { useCallback, useEffect, useRef } from "react";

const SAVE_DELAY = 500;

/** Lê um rascunho deste navegador; conteúdo inválido é tratado como inexistente. */
export function readDraft<T>(key: string | null, restore: (value: unknown) => T | null): T | null {
  if (key === null) return null;
  try {
    return restore(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
}

/**
 * Guarda o trabalho neste navegador logo depois de cada mudança e ao sair da tela.
 *
 * O que é igual ao ponto de partida não é rascunho. Devolve a função que apaga o rascunho de um
 * trabalho concluído.
 */
export function useSavedDraft(key: string | null, work: unknown, start: unknown): () => void {
  const text = JSON.stringify(work);
  const blank = JSON.stringify(start);
  const latest = useRef({ key, text, blank });
  /** O que já está guardado, ou o que veio na abertura. */
  const saved = useRef(text);
  useEffect(() => {
    latest.current = { key, text, blank };
  });

  const save = useCallback(() => {
    const now = latest.current;
    if (now.key === null || now.text === saved.current) return;
    try {
      if (now.text === now.blank) localStorage.removeItem(now.key);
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
