import { ArrowLeft } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { type AnswerDraft, sendAnswer, type StepPlace, type StepResponse } from "../api/lessons";
import { errorMessage } from "../api/client";
import { useReadOnly } from "../classroom/readOnly";
import { Markdown } from "../math/Markdown";
import { Button } from "../ui/Button";
import { readDrawing } from "./sketch";
import { StepCard } from "./StepCard";
import type { Lesson, LessonPath } from "./types";

interface Props {
  classroomId: string;
  path: LessonPath;
  lesson: Lesson;
  /** O professor vê tudo aberto, com o roteiro, e nada do que responde é registrado. */
  isTeacher: boolean;
  /** De todas as aulas do percurso: uma previsão pode voltar em outra aula. */
  responses: StepResponse[];
  onResponse: (response: StepResponse) => void;
  onBack: () => void;
  /** O que fazer ao terminar: próxima aula ou Estúdio. */
  next: ReactNode;
}

export const stepKey = ({ path, lesson, step }: StepPlace) => `${path}/${lesson}/${step}`;

function TeacherNotes({ lesson }: { lesson: Lesson }) {
  const { goal, minutes, questions, watch } = lesson.teacher;
  return (
    <section
      aria-label="Roteiro do professor"
      className="border border-border bg-surface p-4 text-sm sm:p-5"
    >
      <h2 className="mb-2 font-semibold">Roteiro do professor</h2>
      <p>
        <strong>Objetivo:</strong> {goal} <span className="num text-muted">({minutes} min)</span>
      </p>
      <p className="mt-2 font-medium">Perguntas para a discussão</p>
      <ul className="list-disc pl-5">
        {questions.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ul>
      <p className="mt-2">
        <strong>Fique de olho:</strong> {watch}
      </p>
    </section>
  );
}

export function LessonView(props: Props) {
  const { classroomId, path, lesson, isTeacher, responses, onResponse, onBack, next } = props;
  const readOnly = useReadOnly();
  const [local, setLocal] = useState<Record<string, StepResponse>>({});
  const [failed, setFailed] = useState<{
    step: string;
    draft: AnswerDraft;
    message: string;
  } | null>(null);
  const saved = new Map(responses.map((r) => [stepKey(r), r]));
  const placeOf = (step: string, number = lesson.number) => ({
    path: path.id,
    lesson: number,
    step,
  });
  const find = (step: string, number?: number) => {
    const key = stepKey(placeOf(step, number));
    return local[key] ?? saved.get(key);
  };

  const firstOpen = lesson.steps.findIndex((step) => !find(step.id)?.finished);
  const doneCount = firstOpen === -1 ? lesson.steps.length : firstOpen;
  const [visible, setVisible] = useState(() => Math.min(doneCount, lesson.steps.length - 1));
  const lastCard = useRef<HTMLDivElement>(null);
  // Quem retoma a aula chega direto à etapa em que parou.
  const moved = useRef(!isTeacher && doneCount > 0);

  useEffect(() => {
    if (!moved.current) return;
    lastCard.current?.focus({ preventScroll: true });
    lastCard.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [visible]);

  async function save(step: string, draft: AnswerDraft) {
    try {
      onResponse(await sendAnswer(classroomId, placeOf(step), draft));
      setFailed(null);
    } catch (error) {
      setFailed({ step, draft, message: errorMessage(error) });
    }
  }

  function answer(step: string, draft: AnswerDraft) {
    const previous = find(step);
    const attempts = (previous?.attempts ?? 0) + (draft.correct === null ? 0 : 1);
    // A tela responde na hora; o registro no servidor segue em paralelo.
    setLocal((current) => ({
      ...current,
      [stepKey(placeOf(step))]: {
        ...placeOf(step),
        answer: draft.answer,
        solved: previous?.solved || draft.correct === true,
        finished: previous?.finished || draft.finished,
        first_try: previous?.first_try || (draft.correct === true && attempts === 1),
        attempts,
        hints_used: draft.hints_used,
        feedback: previous?.feedback ?? null,
      },
    }));
    if (!isTeacher && !readOnly) void save(step, draft);
  }

  // A previsão desenhada no começo volta na etapa que a compara com o modelo.
  const source = lesson.steps.find((step) => step.kind === "compare")?.source;
  const drawing = source ? readDrawing(find(source.step, source.lesson)?.answer) : null;
  const shown = isTeacher ? lesson.steps : lesson.steps.slice(0, visible + 1);
  const current = lesson.steps[visible];
  const canContinue =
    !isTeacher && visible < lesson.steps.length - 1 && current && find(current.id)?.finished;
  const complete = firstOpen === -1;
  const notes = lesson.steps.filter((step) => step.board && (isTeacher || find(step.id)?.finished));

  return (
    <div className="mx-auto grid max-w-6xl gap-4 p-3 lg:grid-cols-[minmax(0,1fr)_19rem] lg:p-4">
      <div className="min-w-0 space-y-4">
        <header className="border border-border bg-surface p-4 sm:p-5">
          <Button size="sm" onClick={onBack}>
            <ArrowLeft size={14} aria-hidden="true" />
            Todas as aulas
          </Button>
          <p className="mt-4 text-sm text-muted">
            {path.name}, aula <span className="num">{lesson.number}</span>
          </p>
          <h2 className="text-2xl leading-tight font-semibold">{lesson.title}</h2>
          <div className="text-[1.05rem]">
            <Markdown source={lesson.problem} />
          </div>
          {!isTeacher && (
            <div className="mt-3 flex items-center gap-3 text-sm">
              <progress
                aria-label="Progresso na aula"
                max={lesson.steps.length}
                value={doneCount}
                className="h-2 flex-1 accent-accent"
              />
              <span className="num">
                {doneCount} de {lesson.steps.length}
              </span>
            </div>
          )}
        </header>
        {isTeacher && <TeacherNotes lesson={lesson} />}

        {shown.map((step, i) => (
          <div
            key={step.id}
            ref={i === shown.length - 1 ? lastCard : undefined}
            tabIndex={-1}
            className="scroll-mt-4 outline-none"
          >
            <StepCard
              step={step}
              number={i + 1}
              response={find(step.id)}
              space={path.prediction}
              drawing={drawing}
              onAnswer={(draft) => answer(step.id, draft)}
            />
            {isTeacher && (
              <details className="border border-t-0 border-border bg-surface-muted px-4 py-2 text-sm">
                <summary>Explicação que o aluno recebe</summary>
                <Markdown source={step.explain} />
              </details>
            )}
          </div>
        ))}

        {failed && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 border border-danger bg-surface p-3 text-sm"
          >
            Sua resposta não foi registrada. {failed.message}
            <Button size="sm" onClick={() => void save(failed.step, failed.draft)}>
              Tentar de novo
            </Button>
          </div>
        )}
        {canContinue && (
          <Button
            variant="primary"
            size="lg"
            onClick={() => {
              moved.current = true;
              setVisible(visible + 1);
            }}
          >
            Continuar
          </Button>
        )}
        {(complete || isTeacher) && (
          <section aria-label="Síntese" className="border border-border bg-surface p-4 sm:p-5">
            <h3 className="font-semibold">O que construímos</h3>
            <Markdown source={lesson.synthesis} />
            {!isTeacher && <div className="mt-3 flex flex-wrap gap-2">{next}</div>}
          </section>
        )}
      </div>

      <aside aria-label="No quadro" className="lg:sticky lg:top-4 lg:self-start">
        <div className="rounded border-[6px] border-wood bg-board p-4 text-chalk">
          <h3 className="mb-2 border-b border-chalk/40 pb-2 font-semibold text-chalk-yellow">
            No quadro
          </h3>
          {notes.length === 0 ? (
            <p className="text-sm">O que descobrirmos fica anotado aqui.</p>
          ) : (
            <ul className="space-y-1">
              {notes.map((step) => (
                <li key={step.id}>
                  <Markdown source={step.board ?? ""} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
