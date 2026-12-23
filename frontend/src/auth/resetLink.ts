import { useEffect, useState } from "react";

const PREFIX = "#redefinir=";

const readToken = () =>
  window.location.hash.startsWith(PREFIX) ? window.location.hash.slice(PREFIX.length) : null;

/** Token do link de recuperação, retirado do endereço para não ficar no histórico. */
export function useResetToken(): [string | null, () => void] {
  const [token, setToken] = useState(readToken);

  useEffect(() => {
    // Colar o link em uma aba já aberta só muda o fragmento, sem recarregar a página.
    function capture() {
      const found = readToken();
      if (found === null) return;
      setToken(found);
      window.history.replaceState(null, "", window.location.pathname);
    }
    capture();
    window.addEventListener("hashchange", capture);
    return () => window.removeEventListener("hashchange", capture);
  }, []);

  return [token, () => setToken(null)];
}
