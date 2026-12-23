import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { type Exercise, fetchSubmission, type Submission } from "../api/classrooms";
import { LiveField } from "../field/LiveField";
import { EQUATIONS, restoreField } from "../field/snapshot";
import { Controls } from "../lab/Controls";
import { GraphPanel } from "../lab/GraphPanel";
import { restoreSnapshot } from "../lab/snapshot";
import { useLaboratory } from "../lab/useLaboratory";
import { Markdown } from "../math/Markdown";
import { MathView } from "../math/MathView";
import { parseSteps } from "../studio/steps";
import { Button } from "../ui/Button";
import { useResource } from "../ui/hooks";
import { LoadError, Loading } from "../ui/LoadState";

interface Scene {
  title: string;
  body: ReactNode;
}

function LiveGraph({ submission }: { submission: Submission }) {
  const lab = useLaboratory(
    restoreSnapshot(submission.equation_latex ?? "", submission.params_json),
  );
  return (
    <div className="grid gap-4 lg:h-[70vh] lg:grid-cols-[22rem_minmax(0,1fr)]">
      <div className="text-base">
        <Controls lab={lab} />
      </div>
      <div className="min-h-96 border border-border">
        <GraphPanel lab={lab} />
      </div>
    </div>
  );
}

/** Problema, teoria, um passo por vez e o gráfico: a ordem em que se conta uma solução. */
function scenesOf(submission: Submission, exercise: Exercise | undefined): Scene[] {
  const scenes: Scene[] = [];
  const field = restoreField(submission.params_json);
  const latex = submission.equation_latex ?? (field && EQUATIONS[field.model]);
  if (exercise) {
    scenes.push({ title: "O problema", body: <Markdown source={exercise.statement_md} /> });
  }
  if (submission.theory_md || latex) {
    scenes.push({
      title: "A teoria",
      body: (
        <>
          {submission.theory_md && <Markdown source={submission.theory_md} />}
          {latex && <MathView latex={latex} display />}
        </>
      ),
    });
  }
  const steps = parseSteps(submission.steps_md);
  steps.forEach((_, i) => {
    scenes.push({
      title: "A resolução",
      body: (
        <ol className="space-y-5">
          {steps.slice(0, i + 1).map((step, j) => (
            <li key={step.id} className={j < i ? "opacity-60" : ""}>
              {step.kind === "math" ? (
                <MathView latex={step.value} display />
              ) : (
                <Markdown source={step.value} />
              )}
            </li>
          ))}
        </ol>
      ),
    });
  });
  if (field) {
    scenes.push({ title: "O gráfico", body: <LiveField snapshot={field} /> });
  } else if (submission.equation_latex) {
    scenes.push({ title: "O gráfico", body: <LiveGraph submission={submission} /> });
  }
  return scenes;
}

interface Props {
  submissionId: string;
  exercise: Exercise | undefined;
  onClose: () => void;
}

/** Apresentação em tela cheia, para o aluno explicar a solução aos colegas. */
export function Presentation({ submissionId, exercise, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, error, reload } = useResource(`present:${submissionId}`, () =>
    fetchSubmission(submissionId),
  );
  const [index, setIndex] = useState(0);
  const scenes = data ? scenesOf(data, exercise) : [];
  const last = scenes.length - 1;
  const scene = scenes[Math.min(index, last)];

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  const go = (step: number) => setIndex((i) => Math.max(0, Math.min(last, i + step)));
  return (
    <dialog
      ref={dialog}
      aria-label={data ? `Apresentação: ${data.title}` : "Apresentação"}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        // Dentro de um controle do gráfico, as setas são dele.
        if (event.target instanceof Element && event.target.closest("input, [role=tablist]")) return;
        if (["ArrowRight", "PageDown"].includes(event.key)) go(1);
        else if (["ArrowLeft", "PageUp"].includes(event.key)) go(-1);
        else return;
        event.preventDefault();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-dvw max-w-none bg-surface text-text"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-3 border-b-4 border-wood-dark bg-wood px-5 py-3 text-chalk on-dark">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold">{data?.title}</h2>
            <p className="text-sm">{data?.author.name}</p>
          </div>
          <button
            type="button"
            aria-label="Encerrar apresentação"
            onClick={onClose}
            className="inline-flex size-11 items-center justify-center rounded hover:bg-wood-dark"
          >
            <X size={22} aria-hidden="true" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-10" aria-live="polite">
          {error && <LoadError message={error} onRetry={reload} />}
          {!data && !error && <Loading label="Preparando a apresentação…" />}
          {data && !scene && (
            <p>Esta solução é só um arquivo. Abra-o pelo Mural para apresentar.</p>
          )}
          {scene && (
            <div
              className={
                scene.title === "O gráfico" ? "" : "presentation mx-auto max-w-4xl"
              }
            >
              <h3 className="mb-4 text-2xl font-semibold text-accent">{scene.title}</h3>
              {scene.body}
            </div>
          )}
        </div>
        {scenes.length > 0 && (
          <footer className="flex items-center justify-between border-t border-border px-5 py-3">
            <Button disabled={index === 0} onClick={() => go(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
              Voltar
            </Button>
            <span className="num text-sm text-muted">
              {Math.min(index, last) + 1} de {scenes.length}
            </span>
            <Button variant="primary" disabled={index >= last} onClick={() => go(1)}>
              Avançar
              <ChevronRight size={18} aria-hidden="true" />
            </Button>
          </footer>
        )}
      </div>
    </dialog>
  );
}
