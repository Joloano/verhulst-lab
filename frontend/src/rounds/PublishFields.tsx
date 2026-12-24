import type { RoundRef, Submission } from "../api/classrooms";
import { formatDate } from "../mural/format";
import { Field, inputClass, Note } from "../ui/form";

interface Props {
  round: Pick<RoundRef, "is_open" | "deadline"> | null;
  /** Envio da própria pessoa que se corrige: os campos vêm preenchidos. */
  previous?: Submission | null;
}

/** Campos comuns a toda entrega: a teoria usada e quem vê a solução. */
export function PublishFields({ round, previous = null }: Props) {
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
          defaultValue={previous?.theory_md}
          placeholder="Ex.: equação separável; teorema de existência e unicidade"
          className={inputClass}
        />
      </Field>
      {round?.is_open ? (
        <Note>
          Os colegas só veem a sua solução depois do prazo, em {formatDate(round.deadline)}. O
          professor já pode vê-la.
        </Note>
      ) : (
        !round && (
          <label className="flex items-center gap-2 text-sm">
            <input
              name="private"
              type="checkbox"
              defaultChecked={previous?.visibility === "PRIVATE"}
              className="accent-accent"
            />
            Visível só para mim e para o professor
          </label>
        )
      )}
    </>
  );
}
