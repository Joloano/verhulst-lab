import { useCallback, useEffect, useRef, useState } from "react";

import { errorMessage } from "../api/client";

export interface Resource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
}

/** Carrega dados sempre que `key` muda; `null` desliga. Respostas atrasadas são descartadas. */
export function useResource<T>(key: string | null, load: () => Promise<T>): Resource<T> {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>();
  const [version, setVersion] = useState(0);
  const loader = useRef(load);

  useEffect(() => {
    loader.current = load;
  });

  useEffect(() => {
    if (key === null) return;
    let active = true;
    loader.current().then(
      (data) => active && setState({ key, data, error: null }),
      (error: unknown) =>
        active &&
        // Falhou ao recarregar: o que já estava na tela continua disponível.
        setState((last) => ({
          key,
          data: last?.key === key ? last.data : null,
          error: errorMessage(error),
        })),
    );
    return () => {
      active = false;
    };
  }, [key, version]);

  const reload = useCallback(() => setVersion((n) => n + 1), []);
  const current = key !== null && state?.key === key ? state : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? null,
    loading: key !== null && current === null,
    reload,
  };
}

/** Repete `action` enquanto a página está visível, e assim que ela volta a ficar. */
export function usePolling(action: () => void, milliseconds: number) {
  const latest = useRef(action);
  useEffect(() => {
    latest.current = action;
  });
  useEffect(() => {
    const run = () => {
      if (document.visibilityState === "visible") latest.current();
    };
    const timer = setInterval(run, milliseconds);
    document.addEventListener("visibilitychange", run);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [milliseconds]);
}

/** Executa uma ação assíncrona com estado de envio e mensagem de erro. */
export function useAction() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (action: () => Promise<void>) => {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }, []);
  return { pending, error, run };
}
