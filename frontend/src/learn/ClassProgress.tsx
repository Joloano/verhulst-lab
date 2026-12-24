import { ArrowLeft, MessagesSquare, RotateCw } from "lucide-react";
import { type FormEvent, useState } from "react";

import type { Classroom } from "../api/classrooms";
import { fetchOverview, type Overview, sendFeedback, type StudentResponse } from "../api/lessons";
import { useReadOnly } from "../classroom/readOnly";
import { Markdown } from "../math/Markdown";
import { Button } from "../ui/Button";
import { FormError, inputClass } from "../ui/form";
import { useAction, useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";
import { notify } from "../ui/toast";
import { axesOf, MODEL_POINTS } from "./activities";
import { Chart } from "./Chart";
import { DiceChart } from "./ExperimentActivity";
import { finishedSteps, type StepSummary, summarizeStep } from "./overview";
import { readDrawing, readText, readThrows, timesOf } from "./sketch";
import type { Lesson, LessonPath, PredictionSpace } from "./types";

function FeedbackForm(props: {
  classroomId: string;
  response: StudentResponse;
  name: string;
  onSaved: () => void;
}) {
  const { classroomId, response, name, onSaved } = props;
  const [body, setBody] = useState(response.feedback ?? "");
  const { pending, error, run } = useAction();
  const unchanged = body.trim() === (response.feedback ?? "");
  const readOnly = useReadOnly();

  function submit(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      await sendFeedback(classroomId, response, body);
      notify("Devolutiva enviada.");
      onSaved();
    });
  }

  if (readOnly) {
    return response.feedback && <p className="mt-1 text-sm">Devolutiva: {response.feedback}</p>;
  }
  return (
    <form onSubmit={submit} className="mt-2 flex flex-wrap items-end gap-2">
      <textarea
        aria-label={`Devolutiva para ${name}`}
        placeholder="Escreva uma devolutiva"
        rows={1}
        maxLength={2000}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        className={`${inputClass} min-w-48 flex-1`}
      />
      <Button type="submit" size="sm" disabled={pending || unchanged}>
        Enviar devolutiva
      </Button>
      <FormError message={error} />
    </form>
  );
}

function SketchWall(props: { responses: StudentResponse[]; space: PredictionSpace }) {
  const { responses, space } = props;
  const drawings = responses
    .map((response) => readDrawing(response.answer))
    .filter((drawing) => drawing !== null);
  const [model, setModel] = useState(false);
  if (drawings.length === 0) return null;
  const times = timesOf(space);
  const fine = Array.from({ length: MODEL_POINTS + 1 }, (_, i) => (i * space.tMax) / MODEL_POINTS);
  return (
    <div className="mt-3 max-w-2xl">
      <Chart
        label={`Previsões da turma: ${drawings.length}`}
        {...axesOf(space)}
        legend={false}
        lines={[
          ...drawings.map((y, i) => ({
            t: times,
            y,
            color: "color-mix(in srgb, var(--curve-euler) 60%, transparent)",
            label: `Previsão ${i + 1}`,
          })),
          ...(model
            ? [
                {
                  t: fine,
                  y: fine.map(space.model.f),
                  color: "var(--curve-rk4)",
                  label: space.model.label,
                },
              ]
            : []),
        ]}
      />
      <Button size="sm" className="mt-2" onClick={() => setModel(!model)}>
        {model ? "Esconder a curva do modelo" : "Mostrar a curva do modelo"}
      </Button>
    </div>
  );
}

/** Os lançamentos de todos: um a um, o acaso; na média, a regra. */
function DiceWall({ responses }: { responses: StudentResponse[] }) {
  const series = responses
    .map((response) => readThrows(response.answer))
    .filter((left) => left !== null);
  if (series.length === 0) return null;
  return (
    <div className="mt-3 max-w-2xl">
      <DiceChart series={series} label={`Lançamentos da turma: ${series.length}`} />
    </div>
  );
}

interface PanelProps {
  classroomId: string;
  space: PredictionSpace;
  number: number;
  total: number;
  summary: StepSummary;
  nameOf: (userId: string) => string;
  onChanged: () => void;
}

function StepPanel(props: PanelProps) {
  const { classroomId, space, number, total, summary, nameOf, onChanged } = props;
  const { step, responses, finished, solved, firstTry, withHints, wrong } = summary;
  const isText = step.kind === "open" || step.kind === "compare";
  const isDice = step.kind === "experiment" && step.experiment === "dice";
  const graded = !isText && !isDice && step.kind !== "sketch";
  return (
    <li className="border-b border-border px-4 py-4 last:border-b-0">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h4 className="font-medium">
          <span className="num text-muted">{number}.</span> {step.title}
        </h4>
        {summary.worthDiscussing && (
          <span className="inline-flex items-center gap-1 border border-curve-euler px-2 text-sm">
            <MessagesSquare size={14} aria-hidden="true" className="text-curve-euler" />
            Vale discutir
          </span>
        )}
        <span className="num ml-auto text-sm text-muted">
          {finished} de {total} concluíram
        </span>
      </div>
      <progress
        aria-label={`Conclusão de ${step.title}`}
        max={Math.max(1, total)}
        value={finished}
        className="mt-1 h-2 w-full accent-accent"
      />
      {graded && responses.length > 0 && (
        <p className="mt-1 text-sm">
          Acertaram: <span className="num">{solved}</span>, sendo{" "}
          <span className="num">{firstTry}</span> de primeira. Usaram dica:{" "}
          <span className="num">{withHints}</span>.
        </p>
      )}
      {wrong.length > 0 && (
        <div className="mt-2 text-sm">
          <p className="font-medium">Respostas erradas mais comuns</p>
          <ul>
            {wrong.slice(0, 3).map(({ label, students }) => (
              <li key={label} className="flex items-center gap-3">
                <span className="num w-20 shrink-0 text-muted">
                  {students} {students === 1 ? "aluno" : "alunos"}
                </span>
                <Markdown source={label} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {step.kind === "sketch" && <SketchWall responses={responses} space={space} />}
      {isDice && <DiceWall responses={responses} />}
      {isText && (
        <ul className="mt-2 space-y-3">
          {responses.map((response) => (
            <li key={response.user_id} className="border border-border p-3 text-sm">
              <p className="font-medium">{nameOf(response.user_id)}</p>
              <p className="whitespace-pre-wrap">{readText(response.answer)}</p>
              <FeedbackForm
                key={response.feedback}
                classroomId={classroomId}
                response={response}
                name={nameOf(response.user_id)}
                onSaved={onChanged}
              />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function ProgressTable({
  lessons,
  overview,
  nameOf,
  onLesson,
}: {
  lessons: readonly Lesson[];
  overview: Overview;
  nameOf: (id: string) => string;
  onLesson: (lesson: Lesson) => void;
}) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Progresso por aluno">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="px-4 py-2 text-left font-medium">
              Aluno
            </th>
            {lessons.map((lesson) => (
              <th key={lesson.number} scope="col" className="px-1 py-2 text-center">
                <button
                  type="button"
                  title={lesson.title}
                  onClick={() => onLesson(lesson)}
                  className="rounded px-2 py-1 font-medium whitespace-nowrap text-accent underline-offset-2 hover:underline"
                >
                  Aula {lesson.number}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {overview.students.map((student) => (
            <tr key={student.id} className="border-b border-border last:border-b-0">
              <th scope="row" className="px-4 py-2 text-left font-normal whitespace-nowrap">
                {nameOf(student.id)}
              </th>
              {lessons.map((lesson) => {
                const done = finishedSteps(overview, lesson, student.id);
                const all = done === lesson.steps.length;
                return (
                  <td
                    key={lesson.number}
                    className={`num px-1 py-2 text-center ${all ? "font-semibold text-accent" : done === 0 ? "text-muted" : ""}`}
                  >
                    {done}/{lesson.steps.length}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Props {
  classroom: Classroom;
  path: LessonPath;
  initialLesson: number;
  onBack: () => void;
}

/** O que a turma pensou, para o professor preparar a discussão. */
export function ClassProgress({ classroom, path, initialLesson, onBack }: Props) {
  const { data, error, loading, reload } = useResource(`overview:${classroom.id}:${path.id}`, () =>
    fetchOverview(classroom.id, path.id),
  );
  const [number, setNumber] = useState(initialLesson);
  const [showNames, setShowNames] = useState(false);
  const lesson = path.lessons.find((l) => l.number === number) ?? path.lessons[0];

  if (loading) return <Loading label="Reunindo as respostas…" />;
  if (error || !data || !lesson) return <LoadError message={error ?? "Falha"} onRetry={reload} />;

  const nameOf = (id: string) => {
    const index = data.students.findIndex((student) => student.id === id);
    return showNames ? (data.students[index]?.name ?? "Aluno") : `Aluno ${index + 1}`;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-3 lg:p-4">
      <header className="flex flex-wrap items-center gap-3 border border-border bg-surface p-4">
        <Button size="sm" onClick={onBack}>
          <ArrowLeft size={14} aria-hidden="true" />
          Todas as aulas
        </Button>
        <h2 className="text-lg font-semibold">
          Como a turma está pensando
          <span className="block text-sm font-normal text-muted">{path.name}</span>
        </h2>
        <label className="ml-auto flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-accent"
            checked={showNames}
            onChange={(event) => setShowNames(event.target.checked)}
          />
          Mostrar nomes
        </label>
        <Button size="sm" onClick={reload}>
          <RotateCw size={14} aria-hidden="true" />
          Atualizar
        </Button>
        {!showNames && (
          <p className="w-full text-sm text-muted">
            Nomes ocultos: pode projetar esta tela para discutir com a turma.
          </p>
        )}
      </header>

      {data.students.length === 0 ? (
        <p className="border border-border bg-surface p-4 text-sm">
          A turma ainda não tem alunos. Cadastre-os na aba Turma ou envie o código{" "}
          <strong className="num">{classroom.invite_code}</strong>.
        </p>
      ) : (
        <>
          <section aria-label="Progresso da turma" className="border border-border bg-surface">
            <ProgressTable
              lessons={path.lessons}
              overview={data}
              nameOf={nameOf}
              onLesson={(l) => setNumber(l.number)}
            />
          </section>
          <section
            aria-label={`Respostas da aula ${lesson.number}`}
            className="border border-border bg-surface"
          >
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
              <h3 className="font-semibold">Respostas</h3>
              <select
                aria-label="Aula"
                value={number}
                onChange={(event) => setNumber(Number(event.target.value))}
                className="h-9 max-w-full rounded border border-control bg-surface px-2 text-sm"
              >
                {path.lessons.map((l) => (
                  <option key={l.number} value={l.number}>
                    Aula {l.number}: {l.title}
                  </option>
                ))}
              </select>
            </div>
            <ol>
              {lesson.steps.map((step, i) => (
                <StepPanel
                  key={`${lesson.number}/${step.id}`}
                  classroomId={classroom.id}
                  space={path.prediction}
                  number={i + 1}
                  total={data.students.length}
                  summary={summarizeStep(data, lesson, step)}
                  nameOf={nameOf}
                  onChanged={reload}
                />
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}
