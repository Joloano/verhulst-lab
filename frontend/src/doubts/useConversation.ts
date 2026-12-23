import { useCallback, useRef, useState } from "react";

import { errorMessage } from "../api/client";
import { fetchChanges, fetchMessages, type Message } from "../api/conversations";
import { usePolling, useResource } from "../ui/hooks";

const REFRESH_MS = 8_000;

const time = (message: Message) => Date.parse(message.created_at);

/** Junta ao que está na tela as mensagens novas e os avisos de leitura. */
export function mergeMessages(shown: readonly Message[], changed: readonly Message[]): Message[] {
  const all = new Map(shown.map((message) => [message.id, message]));
  const start = shown[0] ? time(shown[0]) : -Infinity;
  for (const message of changed) {
    // A leitura de uma mensagem anterior à primeira da tela deixaria um buraco na conversa.
    if (all.has(message.id) || time(message) >= start) all.set(message.id, message);
  }
  return [...all.values()].sort((a, b) => time(a) - time(b));
}

interface Thread {
  messages: Message[];
  hasEarlier: boolean;
}

/** Uma conversa aberta: começa pelas mensagens recentes e, depois, busca só o que mudou. */
export function useConversation(classroomId: string, studentId: string) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  /** Momento da última consulta, no relógio do servidor. */
  const asOf = useRef<string | null>(null);
  const [updates, setUpdates] = useState(0);
  const first = useResource(`messages:${classroomId}:${studentId}`, async () => {
    const page = await fetchMessages(classroomId, studentId);
    asOf.current = page.as_of;
    setThread({ messages: page.items, hasEarlier: page.has_earlier });
    return page;
  });

  const merge = useCallback((changed: readonly Message[]) => {
    setThread((now) => now && { ...now, messages: mergeMessages(now.messages, changed) });
  }, []);

  const refresh = useCallback(async () => {
    if (asOf.current === null) return first.reload();
    try {
      const { items, as_of } = await fetchChanges(classroomId, studentId, asOf.current);
      asOf.current = as_of;
      merge(items);
      setFailure(null);
      setUpdates((n) => n + 1);
    } catch (error) {
      setFailure(errorMessage(error));
    }
  }, [classroomId, studentId, first.reload, merge]);
  usePolling(() => void refresh(), REFRESH_MS);

  const oldest = thread?.messages[0]?.id;
  const loadEarlier = useCallback(
    async (onArrival: () => void) => {
      if (!oldest) return;
      const page = await fetchMessages(classroomId, studentId, oldest);
      onArrival();
      // `asOf` continua o de antes: as mudanças desde lá ainda não chegaram.
      setThread(
        (now) =>
          now && { messages: [...page.items, ...now.messages], hasEarlier: page.has_earlier },
      );
    },
    [classroomId, studentId, oldest],
  );

  return {
    thread,
    /** Falha ao abrir a conversa ou ao atualizá-la. */
    error: first.error ?? failure,
    /** Muda a cada atualização, mesmo sem novidades. */
    updates,
    reload: first.reload,
    merge,
    loadEarlier,
  };
}
