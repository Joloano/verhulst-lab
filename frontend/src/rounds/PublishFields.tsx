import type { RoundRef } from "../api/classrooms";
import { formatDate } from "../mural/format";
import { Field, inputClass } from "../ui/form";

/** Campos comuns a toda entrega: a teoria usada e quem vê a solução. */
export function PublishFields({ round }: { round: RoundRef | null }) {
  return (
    <>
      <Field
        label={round ? "Teoria utilizada" : "Teoria utilizada (opcional)"}
        hint="Conceitos, teoremas ou métodos que sustentam a sua solução."
      >
        <textarea
          name="theory"
          rows={2}
          required={round !== null}
          maxLength={4000}
          placeholder="Ex.: equação separável; teorema de existência e unicidade"
          className={inputClass}
        />
      </Field>
      {round?.is_open ? (
        <p className="border-l-4 border-accent bg-surface-muted px-3 py-2 text-sm">
          Os colegas só veem a sua solução depois do prazo, em {formatDate(round.deadline)}. O
          professor já pode vê-la.
        </p>
      ) : (
        !round && (
          <label className="flex items-center gap-2 text-sm">
            <input name="private" type="checkbox" className="accent-accent" />
            Visível só para mim e para o professor
          </label>
        )
      )}
    </>
  );
}
