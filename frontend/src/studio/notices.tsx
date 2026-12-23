import { Lock } from "lucide-react";

import type { Exercise } from "../api/classrooms";
import { Markdown } from "../math/Markdown";
import { formatDate } from "../mural/format";
import { Button } from "../ui/Button";

/** Avisa que o trabalho veio do rascunho e permite voltar ao ponto de partida. */
export function RecoveredNotice({ onDiscard }: { onDiscard: () => void }) {
  return (
    <p
      role="status"
      className="flex flex-wrap items-center gap-3 border border-border bg-surface px-3 py-2 text-sm"
    >
      Recuperamos o que você estava fazendo.
      <Button size="sm" onClick={onDiscard}>
        Começar de novo
      </Button>
    </p>
  );
}

/** Enunciado do exercício aberto, com a rodada e o sigilo da solução. */
export function ExerciseStatement({ exercise }: { exercise: Exercise }) {
  const { round, statement_md } = exercise;
  return (
    <details className="px-4 py-3" open>
      <summary className="cursor-pointer text-sm font-medium">Enunciado</summary>
      {round && (
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
          {round.is_open && <Lock size={14} aria-hidden="true" className="shrink-0 text-accent" />}
          {round.title}
          {round.is_open
            ? `: a sua solução fica em sigilo até ${formatDate(round.deadline)}`
            : `, encerrada em ${formatDate(round.deadline)}`}
        </p>
      )}
      <Markdown source={statement_md || "*Sem enunciado; veja o anexo no mural.*"} />
    </details>
  );
}
