import { type FormEvent, useState } from "react";

import { createExercise, type Exercise, updateExercise } from "../api/classrooms";
import { MathField } from "../math/MathField";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";
import { RichText } from "../writing/RichText";
import { ACCEPTED_FILES } from "./format";

interface Props {
  classroomId: string;
  exercise?: Exercise | undefined;
  /** Rodada em que o exercício novo entra. */
  roundId?: string;
  onClose: () => void;
  onSaved: (exercise: Exercise) => void;
}

export function ExerciseDialog({ classroomId, exercise, roundId, onClose, onSaved }: Props) {
  const [latex, setLatex] = useState(exercise?.canonical_latex ?? "");
  const [statement, setStatement] = useState(exercise?.statement_md ?? "");
  const { pending, error, run } = useAction();

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    const draft = {
      title: String(form.get("title") ?? ""),
      statement_md: statement,
      canonical_latex: latex,
      round_id: exercise ? (exercise.round?.id ?? null) : (roundId ?? null),
      default_params: exercise?.default_params ?? {},
      file: file instanceof File && file.size > 0 ? file : null,
    };
    void run(async () => {
      onSaved(
        exercise
          ? await updateExercise(exercise.id, draft)
          : await createExercise(classroomId, draft),
      );
    });
  }

  return (
    <Dialog title={exercise ? "Editar exercício" : "Novo exercício"} size="wide" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Título">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={exercise?.title}
            className={inputClass}
          />
        </Field>
        <div className="text-sm">
          <span className="mb-1 block font-medium">Enunciado</span>
          <RichText
            label="Enunciado"
            initial={exercise?.statement_md ?? ""}
            onChange={setStatement}
          />
          <span className="mt-1 block text-muted">
            O aluno vê o texto como ele aparece aqui. Clique em uma conta para editá-la.
          </span>
        </div>
        <div className="text-sm">
          <span className="mb-1 block font-medium">Equação inicial (opcional)</span>
          <MathField label="Equação inicial" value={latex} onChange={setLatex} />
        </div>
        {!exercise && (
          <Field label="Anexo (opcional)" hint="PDF, PNG, JPEG ou WebP, até 15 MB.">
            <input name="file" type="file" accept={ACCEPTED_FILES} className="text-sm" />
          </Field>
        )}
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Salvando…" : exercise ? "Salvar alterações" : "Publicar exercício"}
        </Button>
      </form>
    </Dialog>
  );
}
