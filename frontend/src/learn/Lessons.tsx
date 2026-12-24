import { ChartColumn, Lock, LockOpen } from "lucide-react";
import { useState } from "react";

import type { Classroom, User } from "../api/classrooms";
import { fetchLessons, releaseLessons, type StepResponse } from "../api/lessons";
import { useReadOnly } from "../classroom/readOnly";
import { Button } from "../ui/Button";
import { FormError } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { notify } from "../ui/toast";
import { ClassProgress } from "./ClassProgress";
import { LESSONS } from "./content";
import { LessonView, stepKey } from "./LessonView";

type Screen =
  { type: "list" } | { type: "lesson"; number: number } | { type: "progress"; number: number };

interface Props {
  user: User;
  classroom: Classroom;
  onOpenStudio: () => void;
}

/** Percurso guiado: do problema do lago à equação logística. */
export function Lessons({ user, classroom, onOpenStudio }: Props) {
  const isTeacher = classroom.professor.id === user.id;
  const readOnly = useReadOnly();
  const { data, error, loading, reload } = useResource(`lessons:${classroom.id}`, () =>
    fetchLessons(classroom.id),
  );
  const [screen, setScreen] = useState<Screen>({ type: "list" });
  const [updates, setUpdates] = useState<Record<string, StepResponse>>({});
  const [releasedNow, setReleasedNow] = useState<number | null>(null);
  const action = useAction();

  if (loading) return <Loading label="Carregando aulas…" />;
  if (error || !data) return <LoadError message={error ?? "Falha"} onRetry={reload} />;

  const released = releasedNow ?? data.released;
  const responses = [
    ...data.responses.filter((r) => !(stepKey(r.lesson, r.step) in updates)),
    ...Object.values(updates),
  ];
  const doneIn = (number: number) =>
    responses.filter((r) => r.lesson === number && r.finished).length;
  const backToList = () => setScreen({ type: "list" });

  function setPace(next: number) {
    void action.run(async () => {
      await releaseLessons(classroom.id, next);
      setReleasedNow(next);
      notify(next > released ? `Aula ${next} aberta para a turma.` : `Aula ${released} fechada.`);
    });
  }

  if (screen.type === "progress") {
    return (
      <ClassProgress classroom={classroom} initialLesson={screen.number} onBack={backToList} />
    );
  }
  const open = screen.type === "lesson" && LESSONS.find((l) => l.number === screen.number);
  if (open) {
    const following = LESSONS.find((l) => l.number === open.number + 1);
    return (
      <LessonView
        key={open.number}
        classroomId={classroom.id}
        lesson={open}
        isTeacher={isTeacher}
        responses={responses}
        onResponse={(r) =>
          setUpdates((current) => ({ ...current, [stepKey(r.lesson, r.step)]: r }))
        }
        onBack={backToList}
        next={
          following === undefined ? (
            <Button variant="primary" onClick={onOpenStudio}>
              Levar meu problema ao Estúdio
            </Button>
          ) : following.number <= released ? (
            <Button
              variant="primary"
              onClick={() => setScreen({ type: "lesson", number: following.number })}
            >
              Ir para a aula {following.number}
            </Button>
          ) : (
            <p className="text-sm text-muted">A próxima aula abre quando o professor liberar.</p>
          )
        }
      />
    );
  }

  const nextLesson = LESSONS.find((l) => l.number <= released && doneIn(l.number) < l.steps.length);
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-3 lg:p-4">
      <header className="border border-border bg-surface p-4 sm:p-5">
        <h2 className="text-xl font-semibold">Do problema à equação logística</h2>
        <p className="mt-1 text-sm text-muted">
          {isTeacher
            ? "Oito aulas em que a turma constrói a equação a partir de um problema. Você abre uma de cada vez e acompanha como cada um está pensando."
            : "Um lago, 10 mil peixes e uma pergunta. A cada aula você prevê, testa e corrige as suas ideias."}
        </p>
        {isTeacher && (
          <Button
            className="mt-3"
            onClick={() => setScreen({ type: "progress", number: Math.max(1, released) })}
          >
            <ChartColumn size={16} aria-hidden="true" />
            Ver como a turma está pensando
          </Button>
        )}
        <FormError message={action.error} />
      </header>
      <ol className="border border-border bg-surface">
        {LESSONS.map((lesson) => {
          const isOpen = lesson.number <= released;
          const done = doneIn(lesson.number);
          const complete = done === lesson.steps.length;
          return (
            <li
              key={lesson.number}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-3 last:border-b-0"
            >
              <span aria-hidden="true" className="num w-6 text-xl font-semibold text-accent">
                {lesson.number}
              </span>
              <div className="min-w-48 flex-1">
                <h3 className="font-medium">{lesson.title}</h3>
                <p className="num text-sm text-muted">
                  {isTeacher
                    ? `${lesson.steps.length} etapas, ${lesson.teacher.minutes} min, ${isOpen ? "aberta" : "fechada"}`
                    : !isOpen
                      ? "O professor ainda não abriu"
                      : complete
                        ? "Concluída"
                        : `${done} de ${lesson.steps.length} etapas`}
                </p>
              </div>
              {isTeacher ? (
                <div className="flex flex-wrap gap-2">
                  {!readOnly && lesson.number === released + 1 && (
                    <Button
                      variant="primary"
                      disabled={action.pending}
                      onClick={() => setPace(lesson.number)}
                    >
                      <LockOpen size={16} aria-hidden="true" />
                      Abrir para a turma
                    </Button>
                  )}
                  {!readOnly && lesson.number === released && (
                    <Button disabled={action.pending} onClick={() => setPace(released - 1)}>
                      <Lock size={16} aria-hidden="true" />
                      Fechar
                    </Button>
                  )}
                  <Button
                    aria-label={`Preparar aula ${lesson.number}`}
                    onClick={() => setScreen({ type: "lesson", number: lesson.number })}
                  >
                    Preparar aula
                  </Button>
                </div>
              ) : isOpen ? (
                <Button
                  variant={lesson === nextLesson ? "primary" : "secondary"}
                  aria-label={`${complete ? "Rever" : done > 0 ? "Continuar" : "Começar"} a aula ${lesson.number}`}
                  onClick={() => setScreen({ type: "lesson", number: lesson.number })}
                >
                  {complete ? "Rever" : done > 0 ? "Continuar" : "Começar"}
                </Button>
              ) : (
                <Lock size={18} aria-hidden="true" className="text-muted" />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
