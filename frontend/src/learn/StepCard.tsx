import { CircleCheck, Lightbulb, MessageSquare } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { AnswerDraft, StepResponse } from "../api/lessons";
import { Markdown } from "../math/Markdown";
import { Button } from "../ui/Button";
import {
  type Attempt,
  ChoiceActivity,
  CompareActivity,
  EquationActivity,
  NumberActivity,
  OpenActivity,
  SketchActivity,
} from "./activities";
import type { Verdict } from "./check";
import { ExperimentActivity } from "./ExperimentActivity";
import { readDrawing, readText } from "./sketch";
import type { PredictionSpace, Step } from "./types";

/** Depois disto, quem travou pode ver a explicação e seguir. */
const ATTEMPTS_BEFORE_HELP = 2;

interface Props {
  step: Step;
  number: number;
  response: StepResponse | undefined;
  /** Onde as previsões do percurso são desenhadas. */
  space: PredictionSpace;
  /** Previsão da primeira aula, usada na comparação. */
  drawing: number[] | null;
  onAnswer: (draft: AnswerDraft) => void;
}

/** O que a pessoa respondeu, para rever uma etapa já concluída. */
function Answered({ step, response }: { step: Step; response: StepResponse }) {
  const { answer } = response;
  if (step.kind === "sketch") {
    return readDrawing(answer) ? (
      <p className="text-sm text-muted">Previsão guardada. Ela volta na aula {step.comparedIn}.</p>
    ) : null;
  }
  if (step.kind === "open" || step.kind === "compare") {
    return (
      <blockquote className="border-l-4 border-border pl-3 text-sm whitespace-pre-wrap">
        {readText(answer)}
      </blockquote>
    );
  }
  return null;
}

function Activity({
  step,
  response,
  space,
  drawing,
  onAttempt,
}: Pick<Props, "step" | "response" | "space" | "drawing"> & {
  onAttempt: (attempt: Attempt) => void;
}) {
  const previous = response?.answer;
  switch (step.kind) {
    case "choice":
      return <ChoiceActivity step={step} previous={previous} onAttempt={onAttempt} />;
    case "number":
      return <NumberActivity step={step} previous={previous} onAttempt={onAttempt} />;
    case "equation":
      return <EquationActivity step={step} previous={previous} onAttempt={onAttempt} />;
    case "sketch":
      return <SketchActivity step={step} space={space} previous={previous} onAttempt={onAttempt} />;
    case "compare":
      return (
        <CompareActivity
          step={step}
          space={space}
          previous={previous}
          drawing={drawing}
          onAttempt={onAttempt}
        />
      );
    case "open":
      return <OpenActivity step={step} previous={previous} onAttempt={onAttempt} />;
    case "experiment":
      return <ExperimentActivity step={step} previous={previous} onAttempt={onAttempt} />;
  }
}

export function StepCard({ step, number, response, space, drawing, onAnswer }: Props) {
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [hints, setHints] = useState(response?.hints_used ?? 0);
  const [misses, setMisses] = useState(response?.solved ? 0 : (response?.attempts ?? 0));
  const [redoing, setRedoing] = useState(false);
  const finished = response?.finished ?? false;
  const feedback = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // O retorno pode nascer abaixo da dobra; quem respondeu precisa vê-lo.
    if (verdict) feedback.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [verdict]);

  const available = step.hints ?? [];

  function attempt({ answer, label, verdict: next }: Attempt) {
    setVerdict(next);
    if (next && !next.correct) setMisses((count) => count + 1);
    else setRedoing(false);
    onAnswer({
      answer,
      label: label.slice(0, 200),
      correct: next?.correct ?? null,
      finished: next?.correct ?? true,
      hints_used: hints,
    });
  }

  function giveUp() {
    setVerdict(null);
    onAnswer({
      answer: response?.answer ?? null,
      correct: null,
      finished: true,
      hints_used: hints,
    });
  }

  const isText = step.kind === "open" || step.kind === "compare" || step.kind === "sketch";
  const isExperiment = step.kind === "experiment";
  return (
    <section
      aria-label={`Etapa ${number}: ${step.title}`}
      className="border border-border bg-surface p-4 sm:p-5"
    >
      <h3 className="flex items-center gap-2 text-sm font-medium text-muted">
        <span className="num">Etapa {number}</span>
        {finished && <CircleCheck size={16} aria-label="Concluída" className="text-accent" />}
      </h3>
      <div className="text-[1.05rem]">
        <Markdown source={step.prompt} />
      </div>

      {(!finished || redoing) && (
        <div className="mt-2">
          <Activity
            step={step}
            response={response}
            space={space}
            drawing={drawing}
            onAttempt={attempt}
          />
        </div>
      )}

      <div ref={feedback} aria-live="polite" className="scroll-mb-4">
        {verdict && (!finished || redoing) && (
          <div className="mt-3 border-l-4 border-curve-euler bg-surface-muted px-3 py-1">
            <Markdown source={verdict.feedback} />
          </div>
        )}
        {finished && !redoing && response && (
          <div className="mt-2 space-y-2">
            <Answered step={step} response={response} />
            <div className="border-l-4 border-accent bg-surface-muted px-3 py-1">
              {verdict?.correct && <Markdown source={`**${verdict.feedback}**`} />}
              <Markdown source={step.explain} />
            </div>
          </div>
        )}
      </div>

      {!finished && hints > 0 && (
        <ul className="mt-3 space-y-1">
          {available.slice(0, hints).map((hint) => (
            <li key={hint} className="flex gap-2">
              <Lightbulb size={16} aria-hidden="true" className="mt-3 shrink-0 text-curve-euler" />
              <Markdown source={hint} />
            </li>
          ))}
        </ul>
      )}
      {!finished && (hints < available.length || (!isText && misses >= ATTEMPTS_BEFORE_HELP)) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {hints < available.length && (
            <Button size="sm" onClick={() => setHints(hints + 1)}>
              <Lightbulb size={14} aria-hidden="true" />
              {hints === 0 ? "Quero uma dica" : "Outra dica"}
            </Button>
          )}
          {!isText && misses >= ATTEMPTS_BEFORE_HELP && (
            <Button size="sm" onClick={giveUp}>
              Ver a explicação e seguir
            </Button>
          )}
        </div>
      )}
      {finished && isText && !redoing && (
        <Button size="sm" className="mt-3" onClick={() => setRedoing(true)}>
          {step.kind === "sketch" ? "Refazer previsão" : "Editar resposta"}
        </Button>
      )}
      {finished && isExperiment && (
        // As etapas seguintes pedem para comparar com o que se viu aqui.
        <Button
          size="sm"
          className="mt-3"
          onClick={() => {
            setVerdict(null);
            setRedoing(!redoing);
          }}
        >
          {redoing ? "Fechar o experimento" : "Experimentar de novo"}
        </Button>
      )}
      {response?.feedback && (
        <div className="mt-3 flex gap-2 border border-border p-3 text-sm">
          <MessageSquare size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
          <p className="whitespace-pre-wrap">
            <strong>Do professor:</strong> {response.feedback}
          </p>
        </div>
      )}
    </section>
  );
}
