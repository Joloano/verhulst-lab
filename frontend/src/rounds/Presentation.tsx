import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import {
  type Exercise,
  fetchExercise,
  fetchSubmission,
  type Submission,
} from "../api/classrooms";
import { FittedPage } from "../documents/FittedPage";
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
  /** Ocupa a tela toda, em vez de uma coluna de texto. */
  wide?: boolean;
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

/** Foto ou PDF, uma página por cena. A chave mantém o arquivo aberto ao passar de página. */
const fileScenes = (submission: Submission): Scene[] =>
  submission.attachments.flatMap((attachment) =>
    Array.from({ length: attachment.page_count ?? 1 }, (_, i) => ({
      title: "A solução",
      wide: true,
      body: <FittedPage key={attachment.id} attachment={attachment} page={i + 1} />,
    })),
  );

/** Problema, teoria, um passo por vez e o gráfico: a ordem em que se conta uma solução. */
function scenesOf(submission: Submission, exercise: Exercise | null): Scene[] {
  const scenes: Scene[] = [];
  const field = restoreField(submission.params_json);
  const latex = submission.equation_latex ?? (field && EQUATIONS[field.model]);
  if (exercise) {
    const statement = exercise.statement_md || "*O enunciado está no anexo do exercício, no mural.*";
    scenes.push({ title: "O problema", body: <Markdown source={statement} /> });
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
    scenes.push({ title: "O gráfico", wide: true, body: <LiveField snapshot={field} /> });
  } else if (submission.equation_latex) {
    // O arquivo gerado pelo Estúdio repete os passos e o gráfico, que aqui são interativos.
    scenes.push({ title: "O gráfico", wide: true, body: <LiveGraph submission={submission} /> });
  } else {
    scenes.push(...fileScenes(submission));
  }
  return scenes;
}

interface Props {
  submissionId: string;
  onClose: () => void;
}

async function loadPresentation(id: string) {
  const submission = await fetchSubmission(id);
  const exercise = submission.exercise_id ? await fetchExercise(submission.exercise_id) : null;
  return { submission, scenes: scenesOf(submission, exercise) };
}

/** Apresentação em tela cheia, para o aluno explicar a solução aos colegas. */
export function Presentation({ submissionId, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { data, error, reload } = useResource(`present:${submissionId}`, () =>
    loadPresentation(submissionId),
  );
  const [index, setIndex] = useState(0);
  const submission = data?.submission;
  const scenes = data?.scenes ?? [];
  const last = scenes.length - 1;
  const scene = scenes[Math.min(index, last)];

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  const go = (step: number) => setIndex((i) => Math.max(0, Math.min(last, i + step)));
  return (
    <dialog
      ref={dialog}
      aria-label={submission ? `Apresentação: ${submission.title}` : "Apresentação"}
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
            <h2 className="truncate text-lg font-semibold">{submission?.title}</h2>
            <p className="text-sm">{submission?.author.name}</p>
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
          {scene && (
            <div
              className={
                scene.wide ? "flex h-full flex-col" : "presentation mx-auto max-w-4xl"
              }
            >
              <h3 className="mb-4 text-2xl font-semibold text-accent">{scene.title}</h3>
              <div className={scene.wide ? "min-h-0 flex-1" : ""}>{scene.body}</div>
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
