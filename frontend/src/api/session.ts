export interface Tokens {
  access_token: string;
}

export type SessionStatus = "restoring" | "in" | "out";

/**
 * O token de acesso vive só na memória da página. O que mantém a sessão entre visitas é um cookie
 * HttpOnly, invisível ao JavaScript. Aqui fica apenas a lembrança de que existe uma sessão, para
 * não consultar o servidor à toa.
 */
const HINT = "verhulst.signedIn";
const listeners = new Set<() => void>();

const remembered = () => localStorage.getItem(HINT) === "1";
let tokens: Tokens | null = null;
let status: SessionStatus = remembered() ? "restoring" : "out";

function apply(next: Tokens | null) {
  tokens = next;
  status = next ? "in" : "out";
  listeners.forEach((notify) => notify());
}

export const session = {
  get: () => tokens,
  status: () => status,
  set(next: Tokens | null) {
    if (next) localStorage.setItem(HINT, "1");
    else localStorage.removeItem(HINT);
    apply(next);
  },
  /** Volta ao estado inicial de uma página recém-aberta. */
  reset() {
    tokens = null;
    status = remembered() ? "restoring" : "out";
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

// Sair em uma aba encerra as outras.
window.addEventListener("storage", (event) => {
  if (event.key === HINT && event.newValue === null && status !== "out") apply(null);
});
