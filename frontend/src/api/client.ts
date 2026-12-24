import { session, type Tokens } from "./session";

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    message: string,
    /** 0 quando o servidor não respondeu. */
    readonly status: number,
  ) {
    super(message);
  }
}

/** Falhas que costumam passar sozinhas: sem conexão, limite por minuto ou serviço fora do ar. */
export const isTemporary = (error: unknown): boolean =>
  error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500);

/** Um arquivo do próprio sistema que não chegou. Cada navegador descreve o erro de um jeito. */
export const isMissingFile = (error: unknown): boolean =>
  error instanceof Error &&
  /dynamically imported module|importing a module script|preload CSS|fetch font/i.test(error.message);

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return isMissingFile(error)
    ? "Uma parte do sistema não pôde ser baixada. Recarregue a página e tente de novo."
    : "Algo deu errado. Tente de novo.";
}

async function send(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = session.get()?.access_token;
  if (token) headers.set("Authorization", `Bearer ${token}`);
  try {
    return await fetch(`/api/v1${path}`, { ...init, headers });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("Não foi possível falar com o servidor.", 0);
  }
}

let refreshing: Promise<boolean> | null = null;

/** Renova o acesso com o cookie da sessão, uma única vez, mesmo com vários pedidos juntos. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= (async () => {
    const response = await send("/auth/refresh", { method: "POST" });
    if (response.ok) session.set((await response.json()) as Tokens);
    else if (response.status === 401) session.set(null);
    else throw await errorFrom(response);
    return response.ok;
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function errorFrom(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const detail = typeof body === "object" && body !== null && "detail" in body ? body.detail : null;
  if (typeof detail === "string") return new ApiError(detail, response.status);
  // Erros de validação do FastAPI chegam como lista, em inglês e por campo.
  const message =
    response.status === 422
      ? "Confira os campos preenchidos."
      : `O servidor respondeu com erro ${response.status}.`;
  return new ApiError(message, response.status);
}

async function fetchOk(path: string, init: RequestInit): Promise<Response> {
  let response = await send(path, init);
  if (response.status === 401 && session.get() && (await refreshSession())) {
    response = await send(path, init);
  }
  if (!response.ok) throw await errorFrom(response);
  return response;
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetchOk(path, init);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const requestBlob = async (path: string): Promise<Blob> => (await fetchOk(path, {})).blob();

export const sendJson = <T>(path: string, body: unknown, method = "POST", signal?: AbortSignal) =>
  request<T>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });

/** Envia um formulário multipart, omitindo campos ausentes. Uma lista repete o campo. */
export function sendForm<T>(
  path: string,
  fields: Record<string, string | Blob | readonly Blob[] | null | undefined>,
  method = "POST",
): Promise<T> {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (Array.isArray(value)) for (const item of value as readonly Blob[]) form.append(name, item);
    else if (value !== null && value !== undefined) form.append(name, value as string | Blob);
  }
  return request<T>(path, { method, body: form });
}
