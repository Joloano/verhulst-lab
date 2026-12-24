import { request } from "./client";

interface StoredDraft {
  /** JSON da tela; `null` se não há rascunho. */
  content: string | null;
  version: string | null;
}

/** Acima disto, o navegador recusa terminar o envio depois de a página fechar. */
const KEEPALIVE_LIMIT = 60_000;

const path = (classroomId: string, slot: string) => `/classrooms/${classroomId}/drafts/${slot}`;

export const fetchDraft = (classroomId: string, slot: string) =>
  request<StoredDraft>(path(classroomId, slot));

/** `null` em `content` apaga o rascunho. `base` é a versão de que ele partiu. */
export function saveDraft(
  classroomId: string,
  slot: string,
  content: string | null,
  base: string | null,
) {
  const body = JSON.stringify({ content, base });
  return request<{ version: string | null }>(path(classroomId, slot), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: body.length < KEEPALIVE_LIMIT,
  });
}
