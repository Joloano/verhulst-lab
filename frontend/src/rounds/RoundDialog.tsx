import type { FormEvent } from "react";

import { createRound, type Round, updateRound } from "../api/rounds";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";

/** `datetime-local` trabalha no fuso da pessoa, sem indicá-lo. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Uma semana é o intervalo entre encontros; termina no fim do dia. */
function nextWeek(): string {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  date.setHours(23, 59, 0, 0);
  return date.toISOString();
}

interface Props {
  classroomId: string;
  round?: Round | undefined;
  /** Número sugerido para o nome. */
  number: number;
  onClose: () => void;
  onSaved: () => void;
}

export function RoundDialog({ classroomId, round, number, onClose, onSaved }: Props) {
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const moment = (name: string) => (text(name) ? new Date(text(name)).toISOString() : null);
    void run(async () => {
      const draft = {
        title: text("title"),
        focus: text("focus"),
        deadline: moment("deadline") ?? "",
        meeting_at: moment("meeting_at"),
        meeting_place: text("meeting_place"),
      };
      if (round) await updateRound(round.id, draft);
      else await createRound(classroomId, draft);
      onSaved();
    });
  }

  return (
    <Dialog title={round ? "Editar rodada" : "Nova rodada"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={round?.title ?? `Rodada ${number}`}
            className={inputClass}
          />
        </Field>
        <Field label="Teoria em foco" hint="Ex.: equações separáveis e problemas de valor inicial.">
          <input name="focus" maxLength={300} defaultValue={round?.focus} className={inputClass} />
        </Field>
        <Field
          label="Prazo"
          hint="Até lá, ninguém vê a solução dos colegas. Depois, todas abrem juntas."
        >
          <input
            name="deadline"
            type="datetime-local"
            required
            defaultValue={toLocalInput(round?.deadline ?? nextWeek())}
            className={inputClass}
          />
        </Field>
        <Field label="Encontro para dúvidas (opcional)">
          <input
            name="meeting_at"
            type="datetime-local"
            defaultValue={toLocalInput(round?.meeting_at ?? null)}
            className={inputClass}
          />
        </Field>
        <Field label="Local ou link do encontro (opcional)">
          <input
            name="meeting_place"
            maxLength={300}
            defaultValue={round?.meeting_place}
            className={inputClass}
          />
        </Field>
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Salvando…" : round ? "Salvar alterações" : "Criar rodada"}
        </Button>
      </form>
    </Dialog>
  );
}
