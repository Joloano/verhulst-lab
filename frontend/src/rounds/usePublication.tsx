import { type ReactNode, useState } from "react";

import type { Classroom, Exercise, Submission, User } from "../api/classrooms";
import { formatDate } from "../mural/format";
import { Note } from "../ui/form";
import { useProblemChoice } from "./problemChoice";

export interface Publication {
  /** Exercício a que o envio se liga. */
  exercise: Exercise | null;
  /** Envio cujo lugar esta versão toma. Sem ele, o envio é novo. */
  replaces: string | null;
  /** Falso enquanto não se sabe se há rodada aberta ou entrega anterior. */
  ready: boolean;
  /** Perguntas e avisos para o formulário. */
  fields: ReactNode;
}

interface Options {
  user: User;
  classroom: Classroom;
  exercise: Exercise | null;
  /** Envio da própria pessoa, reaberto para corrigir. */
  correcting?: Submission | null;
  /** Permite publicar a correção à parte, sem mexer no envio original. */
  offersNew?: boolean;
}

/**
 * Decide se o que a pessoa publica é um envio novo ou toma o lugar de um anterior.
 *
 * Na rodada aberta, vale uma entrega por problema. Um envio que não parte de um exercício precisa
 * dizer de qual problema é: solto, os colegas o veriam antes do prazo.
 */
export function usePublication(options: Options): Publication {
  const { user, classroom, exercise, correcting = null, offersNew = false } = options;
  const [asNew, setAsNew] = useState(false);
  const target = correcting && !correcting.locked && !asNew ? correcting : null;
  const problem = useProblemChoice({
    user,
    classroom,
    exercise,
    question: "É a solução de qual problema?",
    enabled: target === null,
    loads: exercise?.round?.is_open === true,
  });

  const choice = offersNew && correcting && !correcting.locked && !correcting.sealed_until && (
    <fieldset className="text-sm">
      <legend className="mb-1 font-medium">O que fazer com a versão publicada</legend>
      {(
        [
          [false, `Trocar a de ${formatDate(correcting.edited_at ?? correcting.created_at)} por esta`],
          [true, "Manter, e publicar esta como outro envio"],
        ] as const
      ).map(([value, label]) => (
        <label key={label} className="flex items-baseline gap-2 py-1">
          <input
            type="radio"
            name="target"
            className="accent-accent"
            checked={asNew === value}
            onChange={() => setAsNew(value)}
          />
          {label}
        </label>
      ))}
    </fieldset>
  );
  const frozen = correcting?.locked && (
    <Note>
      O prazo terminou, e a sua entrega não muda mais. Esta versão vai para o Mural como outro envio.
    </Note>
  );

  if (target) {
    const sealed = target.sealed_until !== null && (
      <Note>Esta versão toma o lugar da sua entrega. Os comentários continuam.</Note>
    );
    return { exercise, replaces: target.id, ready: true, fields: choice || sealed };
  }
  const { ready, field } = problem;
  const previous = problem.open
    .flatMap((round) => round.deliveries)
    .find((d) => d.exercise_id === problem.exercise?.id && d.author.id === user.id);
  const fields = (
    <>
      {choice}
      {frozen}
      {field}
      {previous && (
        <Note>
          Você já entregou este problema em {formatDate(previous.delivered_at)}. Esta versão toma o
          lugar daquela.
        </Note>
      )}
    </>
  );
  return { exercise: problem.exercise, replaces: previous?.submission_id ?? null, ready, fields };
}
