import { ArrowLeft, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { User } from "../api/classrooms";
import { listMessages, markRead, type Message, sendMessage } from "../api/conversations";
import { Markdown } from "../math/Markdown";
import { formatDate } from "../mural/format";
import { Button } from "../ui/Button";
import { FormError } from "../ui/form";
import { useAction, usePolling, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { RichText } from "../writing/RichText";

const REFRESH_MS = 8_000;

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

function Bubble({ message, own, peer }: { message: Message; own: boolean; peer: string }) {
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
}

export function ConversationView(props: Props) {
  const { user, classroomId, studentId, peer, opening = "", onChanged, onBack } = props;
  const { data, error, loading, reload } = useResource(`messages:${classroomId}:${studentId}`, () =>
    listMessages(classroomId, studentId),
  );
  const [body, setBody] = useState(opening);
  /** Troca a cada envio, para o editor recomeçar vazio. */
  const [round, setRound] = useState(0);
  const { pending, error: failure, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  usePolling(reload, REFRESH_MS);

  const count = data?.length ?? 0;
  const hasNews = data?.some((m) => m.author_id !== user.id && m.read_at === null) ?? false;
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "nearest" });
  }, [count]);
  useEffect(() => {
    if (!hasNews) return;
    // Se falhar, a próxima atualização tenta de novo.
    markRead(classroomId, studentId).then(onChanged, () => undefined);
    // eslint-disable-next-line
  }, [hasNews, count, classroomId, studentId]);

  function send() {
    void run(async () => {
      await sendMessage(classroomId, studentId, body);
      setBody("");
      setRound((n) => n + 1);
      reload();
      onChanged();
    });
  }

  if (loading) return <Loading label="Abrindo a conversa…" />;
  if (!data) return <LoadError message={error ?? "Falha"} onRetry={reload} />;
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
        className="min-h-40 flex-1 px-4 py-3 lg:overflow-y-auto"
        role="log"
        aria-label="Mensagens"
        tabIndex={0}
      >
        {count === 0 ? (
          <p className="text-sm text-muted">
            {user.id === studentId
              ? "Escreva a sua dúvida abaixo. Só você e o professor veem esta conversa."
              : "Nenhuma mensagem ainda. Só você e o aluno veem esta conversa."}
          </p>
        ) : (
          <ul className="space-y-3">
            {data.map((message) => (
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
    </section>
  );
}
