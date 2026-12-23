import { useState } from "react";

import type { Classroom, User } from "../api/classrooms";
import type { Conversation } from "../api/conversations";
import { formatDate } from "../mural/format";
import { ConversationView } from "./ConversationView";

interface Props {
  user: User;
  classroom: Classroom;
  conversations: Conversation[];
  opening?: string;
  onChanged: () => void;
}

/** Quem espera resposta há mais tempo vem primeiro; depois, as conversas mais recentes. */
function byUrgency(a: Conversation, b: Conversation): number {
  if (a.awaiting_reply !== b.awaiting_reply) return a.awaiting_reply ? -1 : 1;
  const order = (a.last_at ?? "").localeCompare(b.last_at ?? "");
  return a.awaiting_reply ? order : -order;
}

function status({ awaiting_reply, last_at }: Conversation) {
  if (last_at === null) return "Sem mensagens";
  return awaiting_reply
    ? `Aguarda resposta desde ${formatDate(last_at)}`
    : `Respondida em ${formatDate(last_at)}`;
}

/** Espaço de dúvidas: o aluno fala com o professor; o professor, com cada aluno. */
export function Doubts({ user, classroom, conversations, opening, onChanged }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const isTeacher = classroom.professor.id === user.id;

  if (!isTeacher) {
    return (
      <div className="mx-auto max-w-3xl p-3 lg:h-full lg:p-4">
        <ConversationView
          user={user}
          classroomId={classroom.id}
          studentId={user.id}
          peer={classroom.professor.name}
          {...(opening ? { opening } : {})}
          onChanged={onChanged}
        />
      </div>
    );
  }

  const sorted = [...conversations].sort(byUrgency);
  const current = conversations.find((c) => c.student.id === selected);
  return (
    <div className="mx-auto grid max-w-6xl gap-3 p-3 lg:h-full lg:grid-cols-[20rem_minmax(0,1fr)] lg:p-4">
      <nav
        aria-label="Conversas"
        className={`border border-border bg-surface lg:overflow-y-auto ${current ? "max-lg:hidden" : ""}`}
      >
        <h2 className="border-b border-border px-4 py-3 font-semibold">Dúvidas da turma</h2>
        {sorted.length === 0 && (
          <p className="p-4 text-sm text-muted">
            Ainda não há alunos. Cadastre-os na aba Alunos ou envie o código da turma.
          </p>
        )}
        <ul>
          {sorted.map((conversation) => (
            <li key={conversation.student.id} className="border-b border-border">
              <button
                type="button"
                aria-current={conversation.student.id === selected}
                onClick={() => setSelected(conversation.student.id)}
                className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm -outline-offset-2 hover:bg-surface-muted aria-current:bg-surface-muted"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{conversation.student.name}</span>
                  <span className="block text-xs text-muted">{status(conversation)}</span>
                </span>
                {conversation.unread > 0 && (
                  <span className="num shrink-0 rounded-full bg-accent px-2 py-0.5 text-xs text-surface">
                    {conversation.unread} {conversation.unread === 1 ? "nova" : "novas"}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {current ? (
        <ConversationView
          key={current.student.id}
          user={user}
          classroomId={classroom.id}
          studentId={current.student.id}
          peer={current.student.name}
          onChanged={onChanged}
          onBack={() => setSelected(null)}
        />
      ) : (
        sorted.length > 0 && (
          <p className="self-start border border-border bg-surface p-4 text-sm text-muted max-lg:hidden">
            Escolha um aluno para ler e responder.
          </p>
        )
      )}
    </div>
  );
}
