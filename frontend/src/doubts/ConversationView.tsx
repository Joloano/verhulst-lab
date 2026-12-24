import { ArrowLeft, Send } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { User } from "../api/classrooms";
import { markRead, type Message, sendMessage } from "../api/conversations";
import { useReadOnly } from "../classroom/readOnly";
import { Markdown } from "../math/Markdown";
import { formatDate } from "../mural/format";
import { Button } from "../ui/Button";
import { FormError } from "../ui/form";
import { useAction } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { RichText } from "../writing/RichText";
import { useConversation } from "./useConversation";

interface Props {
  user: User;
  classroomId: string;
  studentId: string;
  /** Nome de quem está do outro lado. */
  peer: string;
  /** Início da mensagem, em Markdown, quando a dúvida vem de um exercício. */
  opening?: string;
  /** Chamado ao ler ou enviar, para atualizar os avisos. */
  onChanged: () => void;
  onBack?: () => void;
}

interface BubbleProps {
  message: Message;
  own: boolean;
  peer: string;
}

/** Com `memo`, cada consulta só redesenha as mensagens que mudaram, e não a conversa inteira. */
const Bubble = memo(function Bubble({ message, own, peer }: BubbleProps) {
  return (
    <li className={`flex ${own ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[85%] min-w-0 rounded border px-3 py-2 text-sm ${
          own ? "border-accent/40 bg-surface-muted" : "border-border bg-surface"
        }`}
      >
        <p className="text-xs text-muted">
          <span className="font-medium">{own ? "Você" : peer}</span>{" "}
          <time dateTime={message.created_at} className="num">
            {formatDate(message.created_at)}
          </time>
          {own && message.read_at && ", lida"}
        </p>
        <Markdown source={message.body} />
      </div>
    </li>
  );
});

export function ConversationView(props: Props) {
  const { user, classroomId, studentId, peer, opening = "", onChanged, onBack } = props;
  const { thread, error, updates, reload, merge, loadEarlier } = useConversation(
    classroomId,
    studentId,
  );
  const [body, setBody] = useState(opening);
  /** Troca a cada envio, para o editor recomeçar vazio. */
  const [round, setRound] = useState(0);
  const { pending, error: failure, run } = useAction();
  const earlier = useAction();
  const readOnly = useReadOnly();
  const log = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  /** Primeira mensagem da tela e a posição dela, logo antes de entrarem as anteriores. */
  const held = useRef<{ element: Element; top: number } | null>(null);

  const messages = thread?.messages ?? [];
  const firstId = messages[0]?.id;
  const lastId = messages.at(-1)?.id;
  const hasEarlier = thread?.hasEarlier ?? false;
  const hasNews = messages.some((m) => m.author_id !== user.id && m.read_at === null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [lastId]);
  useLayoutEffect(() => {
    if (!held.current || !log.current) return;
    const { element, top } = held.current;
    held.current = null;
    // Quem lia continua no mesmo ponto. No computador rola a lista; no celular, a página.
    const moved = () => element.getBoundingClientRect().top - top;
    log.current.scrollTop += moved();
    if (moved() !== 0) window.scrollBy(0, moved());
    // O botão que tinha o foco pode ter acabado de sair da tela.
    if (!hasEarlier) log.current.focus({ preventScroll: true });
  }, [firstId, hasEarlier]);
  useEffect(() => {
    if (!hasNews) return;
    // Se falhar, a próxima atualização tenta de novo.
    markRead(classroomId, studentId).then(onChanged, () => undefined);
    // eslint-disable-next-line
  }, [hasNews, updates, classroomId, studentId]);

  function send() {
    void run(async () => {
      merge([await sendMessage(classroomId, studentId, body)]);
      setBody("");
      setRound((n) => n + 1);
      onChanged();
    });
  }

  function holdPosition() {
    const element = log.current?.querySelector("li");
    if (element) held.current = { element, top: element.getBoundingClientRect().top };
  }

  if (!thread) {
    return error ? (
      <LoadError message={error} onRetry={reload} />
    ) : (
      <Loading label="Abrindo a conversa…" />
    );
  }
  return (
    <section
      aria-label={`Conversa com ${peer}`}
      className="flex min-h-0 flex-col border border-border bg-surface lg:h-full"
    >
      <header className="flex items-center gap-2 border-b border-border px-4 py-2">
        {onBack && (
          <Button size="sm" className="lg:hidden" onClick={onBack}>
            <ArrowLeft size={14} aria-hidden="true" />
            Alunos
          </Button>
        )}
        <h2 className="font-semibold">{peer}</h2>
      </header>
      <div
        ref={log}
        className="min-h-40 flex-1 px-4 py-3 lg:overflow-y-auto"
        role="log"
        // Quem usa leitor de tela não quer ouvir 50 mensagens antigas de uma vez.
        aria-live={earlier.pending ? "off" : "polite"}
        aria-label="Mensagens"
        tabIndex={0}
      >
        {hasEarlier && (
          <div className="mb-3 flex flex-col items-center gap-2">
            <Button
              size="sm"
              disabled={earlier.pending}
              onClick={() => void earlier.run(() => loadEarlier(holdPosition))}
            >
              {earlier.pending ? "Carregando…" : "Ver mensagens anteriores"}
            </Button>
            <FormError message={earlier.error} />
          </div>
        )}
        {messages.length === 0 ? (
          <p className="text-sm text-muted">
            {readOnly
              ? "Nenhuma mensagem nesta conversa."
              : user.id === studentId
                ? "Escreva a sua dúvida abaixo. Só você e o professor veem esta conversa."
                : "Nenhuma mensagem ainda. Só você e o aluno veem esta conversa."}
          </p>
        ) : (
          <ul className="space-y-3">
            {messages.map((message) => (
              <Bubble
                key={message.id}
                message={message}
                own={message.author_id === user.id}
                peer={peer}
              />
            ))}
          </ul>
        )}
        <div ref={end} />
      </div>
      {!readOnly && (
        <div className="space-y-2 border-t border-border p-3">
          <RichText
            key={round}
            label="Mensagem"
            initial={round === 0 ? opening : ""}
            onChange={setBody}
            compact
          />
          <FormError message={failure ?? error} />
          <Button variant="primary" disabled={pending || !body.trim()} onClick={send}>
            <Send size={16} aria-hidden="true" />
            {pending ? "Enviando…" : "Enviar"}
          </Button>
        </div>
      )}
    </section>
  );
}
