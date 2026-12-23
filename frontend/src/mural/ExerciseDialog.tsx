import { Library } from "lucide-react";
import { type FormEvent, useState } from "react";

import { createExercise, type Exercise, updateExercise } from "../api/classrooms";
import { MathField } from "../math/MathField";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";
import { exerciseParams, type Problem, problemLatex } from "../problems/catalog";
import { ProblemBank } from "../problems/ProblemBank";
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
  const [params, setParams] = useState(exercise?.default_params ?? {});
  const [shared, setShared] = useState(!exercise?.model_hidden);
  const [chosen, setChosen] = useState<Problem | null>(null);
  const [browsing, setBrowsing] = useState(false);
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
      default_params: params,
      shares_model: shared,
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
      {!exercise && (
        <div className="mb-4 border-b border-border pb-4">
          <Button aria-expanded={browsing} onClick={() => setBrowsing(!browsing)}>
            <Library size={16} aria-hidden="true" />
            {browsing ? "Escrever o meu problema" : "Escolher um problema pronto"}
          </Button>
        </div>
      )}
      {browsing && (
        <ProblemBank
          onChoose={(problem) => {
            setChosen(problem);
            setStatement(problem.statement);
            setLatex(problemLatex(problem));
            setParams(exerciseParams(problem));
            setShared(false);
            setBrowsing(false);
          }}
        />
      )}
      <form key={chosen?.id} hidden={browsing} onSubmit={submit} className="space-y-4">
        <Field label="Título">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={chosen?.title ?? exercise?.title}
            className={inputClass}
          />
        </Field>
        <div className="text-sm">
          <span className="mb-1 block font-medium">Enunciado</span>
          <RichText
            label="Enunciado"
            initial={statement}
            onChange={setStatement}
          />
          <span className="mt-1 block text-muted">
            O aluno vê o texto como ele aparece aqui. Clique em uma conta para editá-la.
          </span>
        </div>
        <div className="space-y-2 text-sm">
          <span className="block font-medium">Equação do modelo (opcional)</span>
          <MathField label="Equação do modelo" value={latex} onChange={setLatex} />
          {latex.trim() && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1 accent-accent"
                checked={shared}
                onChange={(event) => setShared(event.target.checked)}
              />
              <span>
                Entregar a equação pronta à turma
                <span className="block text-muted">
                  {shared
                    ? "O aluno abre o Estúdio com ela e os valores já preenchidos."
                    : "Só você a vê. Chegar a ela e aos valores faz parte do problema."}
                </span>
              </span>
            </label>
          )}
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
