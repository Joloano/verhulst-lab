import { type FormEvent, useState } from "react";

import {
  type Classroom,
  type Exercise,
  publishSubmission,
  type Submission,
  type SubmissionDraft,
  type SubmissionKind,
  type User,
} from "../api/classrooms";
import { PublishFields } from "../rounds/PublishFields";
import { usePublication } from "../rounds/usePublication";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";

const FORMATS: readonly { id: SubmissionKind; label: string; hint: string }[] = [
  { id: "INTERACTIVE", label: "Interativa", hint: "A turma abre no Estúdio e move os sliders." },
  { id: "PDF", label: "PDF", hint: "Enunciado, passos, parâmetros e gráfico." },
  { id: "IMAGE", label: "Foto (PNG)", hint: "Cartão com equação, parâmetros e gráfico." },
];

/** O que cada estúdio sabe do trabalho; o resto vem do formulário. */
export type Study = Pick<SubmissionDraft, "steps_md" | "equation_latex" | "params_json" | "file">;

interface Props {
  user: User;
  classroom: Classroom;
  exercise: Exercise | null;
  /** Solução da própria pessoa, reaberta para corrigir. */
  correcting: Submission | null;
  title: string;
  compose: (kind: SubmissionKind, text: { title: string; theory: string }) => Promise<Study>;
  onClose: () => void;
  onSent: (submission: Submission) => void;
}

/** Publica o que foi feito no Estúdio, como envio novo ou no lugar de um anterior. */
export function SendDialog(props: Props) {
  const { user, classroom, exercise, correcting, compose, onClose, onSent } = props;
  const { pending, error, run } = useAction();
  const [kind, setKind] = useState<SubmissionKind>(correcting?.kind ?? "INTERACTIVE");
  const publication = usePublication({ user, classroom, exercise, correcting, offersNew: true });
  const action = publication.replaces ? "Salvar correção" : "Publicar";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const theory = String(form.get("theory") ?? "").trim();
    void run(async () => {
      onSent(
        await publishSubmission(classroom.id, publication.replaces, {
          kind,
          title,
          theory_md: theory,
          exercise_id: publication.exercise?.id ?? null,
          visibility: form.has("private") ? "PRIVATE" : "CLASS_FEED",
          ...(await compose(kind, { title, theory })),
        }),
      );
    });
  }

  return (
    <Dialog title={publication.replaces ? "Salvar correção" : "Publicar no mural"} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Título">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={props.title}
            className={inputClass}
          />
        </Field>
        <fieldset className="text-sm">
          <legend className="mb-1 font-medium">Formato</legend>
          {FORMATS.map(({ id, label, hint }) => (
            <label key={id} className="flex items-baseline gap-2 border-t border-border py-2">
              <input
                type="radio"
                name="kind"
                checked={kind === id}
                onChange={() => setKind(id)}
                aria-label={label}
                className="accent-accent"
              />
              <span className="w-24 shrink-0">{label}</span>
              <span className="text-muted">{hint}</span>
            </label>
          ))}
        </fieldset>
        {publication.fields}
        <PublishFields round={publication.exercise?.round ?? null} previous={correcting} />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending || !publication.ready}>
          {pending ? "Enviando…" : action}
        </Button>
      </form>
    </Dialog>
  );
}
