import { type ReactNode, useState } from "react";

import type { Classroom, Exercise, User } from "../api/classrooms";
import { listRounds, type Round } from "../api/rounds";
import { Field, inputClass } from "../ui/form";
import { useResource } from "../ui/hooks";
import { LoadError } from "../ui/LoadState";

const NONE = "nenhum";

export interface ProblemChoice {
  /** Exercício a que o envio se liga. */
  exercise: Exercise | null;
  /** Falso enquanto não se sabe se há uma rodada aberta. */
  ready: boolean;
  field: ReactNode;
  /** Rodadas abertas, se foi preciso consultá-las. */
  open: Round[];
}

/**
 * Exercício de um envio. Se ele não partiu de um e há rodada aberta, pergunta: pode ser a solução
 * de um problema, que os colegas só devem ver depois do prazo.
 */
export function useProblemChoice(options: {
  classroom: Classroom;
  user: User;
  exercise: Exercise | null;
  question: string;
  /** Falso quando o destino do envio já está decidido. */
  enabled?: boolean;
  /** Consulta as rodadas mesmo sem ter o que perguntar. */
  loads?: boolean;
}): ProblemChoice {
  const { classroom, user, exercise, question, enabled = true, loads = false } = options;
  // O que o professor publica não é entrega.
  const isStudent = classroom.professor.id !== user.id;
  const asks = enabled && isStudent && (exercise === null || loads);
  const { data, error, reload } = useResource(asks ? `rounds:${classroom.id}` : null, () =>
    listRounds(classroom.id),
  );
  const [answer, setAnswer] = useState("");

  if (!asks) return { exercise, ready: true, field: null, open: [] };
  if (!data) {
    const field = error ? (
      <LoadError message={error} onRetry={reload} />
    ) : (
      <p role="status" className="text-sm text-muted">
        Verificando se há rodada aberta…
      </p>
    );
    return { exercise, ready: false, field, open: [] };
  }
  const open = data.rounds.filter((round) => round.is_open);
  const problems = open.flatMap((round) => round.exercises);
  if (exercise !== null || problems.length === 0) {
    return { exercise, ready: true, field: null, open };
  }
  return {
    open,
    exercise: problems.find(({ id }) => id === answer) ?? null,
    ready: true,
    field: (
      <Field
        label={question}
        hint={
          answer === NONE
            ? "A turma vê este envio assim que ele for publicado."
            : "O que é de um problema da rodada fica em sigilo até o prazo."
        }
      >
        <select
          required
          value={answer}
          onChange={(event) => setAnswer(event.target.value)}
          className={inputClass}
        >
          <option value="" disabled>
            Escolha…
          </option>
          {problems.map(({ id, title }) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
          <option value={NONE}>Nenhum deles</option>
        </select>
      </Field>
    ),
  };
}
