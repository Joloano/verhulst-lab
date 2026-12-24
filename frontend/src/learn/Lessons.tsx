import { ChartColumn, Lock, LockOpen } from "lucide-react";
import { useState } from "react";

import type { Classroom, User } from "../api/classrooms";
import {
  fetchLessons,
  type PathId,
  type Released,
  releaseLessons,
  type StepResponse,
} from "../api/lessons";
import { useReadOnly } from "../classroom/readOnly";
import { Button } from "../ui/Button";
import { FormError } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { Tabs } from "../ui/Tabs";
import { notify } from "../ui/toast";
import { ClassProgress } from "./ClassProgress";
import { LessonView, stepKey } from "./LessonView";
import { PATHS } from "./paths";
import type { LessonPath } from "./types";

type Screen =
  { type: "list" } | { type: "lesson"; number: number } | { type: "progress"; number: number };

interface Props {
  user: User;
  classroom: Classroom;
  onOpenStudio: () => void;
}

/** Percursos guiados. Em cada um, o professor abre as aulas no ritmo da turma. */
export function Lessons({ user, classroom, onOpenStudio }: Props) {
  const isTeacher = classroom.professor.id === user.id;
  const readOnly = useReadOnly();
  const { data, error, loading, reload } = useResource(`lessons:${classroom.id}`, () =>
    fetchLessons(classroom.id),
  );
  const [screen, setScreen] = useState<Screen>({ type: "list" });
  const [chosen, setChosen] = useState<PathId | null>(null);
  const [updates, setUpdates] = useState<Record<string, StepResponse>>({});
  const [releasedNow, setReleasedNow] = useState<Released>({});
  const action = useAction();

  if (loading) return <Loading label="Carregando aulas…" />;
  if (error || !data) return <LoadError message={error ?? "Falha"} onRetry={reload} />;

  const responses = [
    ...data.responses.filter((r) => !(stepKey(r) in updates)),
    ...Object.values(updates),
  ];
  const releasedIn = ({ id }: LessonPath) => releasedNow[id] ?? data.released[id] ?? 0;
  const doneIn = ({ id }: LessonPath, number: number) =>
    responses.filter((r) => r.path === id && r.lesson === number && r.finished).length;
  const pendingIn = (path: LessonPath) =>
    path.lessons.find(
      (l) => l.number <= releasedIn(path) && doneIn(path, l.number) < l.steps.length,
    );

  // Sem escolha, abre onde há o que fazer: no percurso da última resposta ou no primeiro aberto.
  const waiting = PATHS.filter(pendingIn);
  const last = responses.findLast((r) => waiting.some(({ id }) => id === r.path));
  const current = waiting.find(({ id }) => id === last?.path) ?? waiting[0] ?? PATHS[0];
  const path = PATHS.find(({ id }) => id === chosen) ?? current;
  if (!path) return null;
  const { lessons } = path;
  const released = releasedIn(path);

  const backToList = () => setScreen({ type: "list" });
  function show(next: Screen) {
    // Terminar a aula muda o que há para fazer, e a lista não pode trocar de percurso sozinha.
    if (path) setChosen(path.id);
    setScreen(next);
  }

  function setPace({ id, name }: LessonPath, next: number) {
    void action.run(async () => {
      await releaseLessons(classroom.id, id, next);
      setReleasedNow((now) => ({ ...now, [id]: next }));
      setChosen(id);
      notify(
        next > released
          ? `${name}: aula ${next} aberta para a turma.`
          : `${name}: aula ${released} fechada.`,
      );
    });
  }

  if (screen.type === "progress") {
    return (
      <ClassProgress
        classroom={classroom}
        path={path}
        initialLesson={screen.number}
        onBack={backToList}
      />
    );
  }
  const open = screen.type === "lesson" && lessons.find((l) => l.number === screen.number);
  if (open) {
    const following = lessons.find((l) => l.number === open.number + 1);
    return (
      <LessonView
        key={`${path.id}/${open.number}`}
        classroomId={classroom.id}
        path={path}
        lesson={open}
        isTeacher={isTeacher}
        responses={responses.filter((r) => r.path === path.id)}
        onResponse={(r) => setUpdates((now) => ({ ...now, [stepKey(r)]: r }))}
        onBack={backToList}
        next={
          following === undefined ? (
            <Button variant="primary" onClick={onOpenStudio}>
              Levar meu problema ao Estúdio
            </Button>
          ) : following.number <= released ? (
            <Button
              variant="primary"
              onClick={() => show({ type: "lesson", number: following.number })}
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

  const nextLesson = pendingIn(path);
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-3 lg:p-4">
      <header className="border border-border bg-surface">
        <div className="border-b border-border px-1 sm:px-2">
          <Tabs
            label="Percursos"
            options={PATHS.map((option) => ({
              id: option.id,
              label: (
                <span className="inline-flex items-center gap-1.5">
                  {option.name}{" "}
                  {releasedIn(option) === 0 && (
                    <>
                      <Lock size={14} aria-hidden="true" />
                      <span className="sr-only">(fechado)</span>
                    </>
                  )}
                </span>
              ),
            }))}
            value={path.id}
            onChange={setChosen}
          />
        </div>
        <div className="p-4 sm:p-5">
          <h2 className="text-xl font-semibold">{path.title}</h2>
          <p className="mt-1 text-sm text-muted">{isTeacher ? path.overview : path.invitation}</p>
          {isTeacher && (
            <Button
              className="mt-3"
              onClick={() => show({ type: "progress", number: Math.max(1, released) })}
            >
              <ChartColumn size={16} aria-hidden="true" />
              Ver como a turma está pensando
            </Button>
          )}
          <FormError message={action.error} />
        </div>
      </header>
      <ol aria-label={`Aulas de ${path.name}`} className="border border-border bg-surface">
        {lessons.map((lesson) => {
          const isOpen = lesson.number <= released;
          const done = doneIn(path, lesson.number);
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
                      onClick={() => setPace(path, lesson.number)}
                    >
                      <LockOpen size={16} aria-hidden="true" />
                      Abrir para a turma
                    </Button>
                  )}
                  {!readOnly && lesson.number === released && (
                    <Button disabled={action.pending} onClick={() => setPace(path, released - 1)}>
                      <Lock size={16} aria-hidden="true" />
                      Fechar
                    </Button>
                  )}
                  <Button
                    aria-label={`Preparar aula ${lesson.number}`}
                    onClick={() => show({ type: "lesson", number: lesson.number })}
                  >
                    Preparar aula
                  </Button>
                </div>
              ) : isOpen ? (
                <Button
                  variant={lesson === nextLesson ? "primary" : "secondary"}
                  aria-label={`${complete ? "Rever" : done > 0 ? "Continuar" : "Começar"} a aula ${lesson.number}`}
                  onClick={() => show({ type: "lesson", number: lesson.number })}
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
