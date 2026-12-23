import { Check, CircleAlert, PenLine, Sigma, Trash2, Type, X } from "lucide-react";
import { useState } from "react";

import type { Verdict } from "../lab/attempt";
import { Markdown } from "../math/Markdown";
import { MathField } from "../math/MathField";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/form";
import { HandwritingDialog } from "../writing/HandwritingDialog";
import { newStep, parseSteps, serializeSteps, type Step } from "./steps";
import type { AttemptCheck } from "./useAttempt";

const TONES = {
  correct: { icon: Check, className: "border-stable" },
  partial: { icon: CircleAlert, className: "border-curve-euler" },
  wrong: { icon: X, className: "border-danger" },
  unsupported: { icon: CircleAlert, className: "border-control" },
} as const;

function VerdictNote({ verdict }: { verdict: Verdict }) {
  const { icon: Icon, className } = TONES[verdict.status];
  return (
    <div className={`mt-2 border-l-4 bg-surface-muted px-3 py-2 text-sm ${className}`}>
      <p className="flex items-center gap-1.5 font-medium">
        <Icon size={16} aria-hidden="true" />
        {verdict.title}
      </p>
      <p className="mt-0.5">{verdict.detail}</p>
      {verdict.curve && (
        <p className="mt-0.5 text-muted">Compare com a curva “Sua solução” no gráfico.</p>
      )}
    </div>
  );
}

interface Props {
  /** Markdown com as contas entre `$$`. */
  value: string;
  onChange: (value: string) => void;
  /** Sem isto, as contas não são conferidas, como nas equações parciais. */
  attempt?: AttemptCheck;
  /** Como a solução final começa, por exemplo `P(t)`. */
  solutionName?: string;
}

export function StepsEditor({ value, onChange, attempt, solutionName }: Props) {
  const [steps, setSteps] = useState(() => parseSteps(value));
  const [emitted, setEmitted] = useState(value);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [writing, setWriting] = useState(false);
  // Rascunho descartado ou outro exercício: o texto mudou fora daqui.
  if (value !== emitted) {
    setSteps(parseSteps(value));
    setEmitted(value);
  }

  function commit(next: Step[]) {
    const text = serializeSteps(next);
    setSteps(next);
    setEmitted(text);
    onChange(text);
  }

  /** Entra depois do passo em que a pessoa está, ou no fim. */
  function add(step: Step) {
    const index = steps.findIndex(({ id }) => id === activeId);
    const position = index === -1 ? steps.length : index + 1;
    commit([...steps.slice(0, position), step, ...steps.slice(position)]);
    setActiveId(step.id);
  }

  function edit(id: number, text: string) {
    if (attempt?.stepId === id) attempt.clear();
    commit(steps.map((step) => (step.id === id ? { ...step, value: text } : step)));
  }

  function remove(id: number) {
    if (attempt?.stepId === id) attempt.clear();
    commit(steps.filter((step) => step.id !== id));
  }

  return (
    <div className="space-y-3">
      {steps.length > 0 && (
        <ol aria-label="Passos da resolução" className="space-y-3">
          {steps.map(({ id, kind, value: text }, i) => (
            <li key={id} onFocusCapture={() => setActiveId(id)} className="flex gap-2">
              <span aria-hidden="true" className="num w-5 shrink-0 pt-2 text-sm text-muted">
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                {kind === "math" ? (
                  <>
                    <MathField
                      label={`Passo ${i + 1}, conta`}
                      value={text}
                      onChange={(next) => edit(id, next)}
                      onEnter={() => add(newStep("math"))}
                      autoFocus={id === activeId}
                      palette={id === activeId}
                    />
                    {attempt && <div className="mt-1.5 flex items-center gap-2">
                      <Button
                        size="sm"
                        aria-label={`Conferir passo ${i + 1}`}
                        disabled={!text.trim() || attempt.pending}
                        onClick={() => attempt.check(id, text)}
                      >
                        <Check size={14} aria-hidden="true" />
                        {attempt.pending && attempt.stepId === id ? "Conferindo…" : "Conferir"}
                      </Button>
                    </div>}
                  </>
                ) : (
                  <>
                    <textarea
                      aria-label={`Passo ${i + 1}, explicação`}
                      rows={Math.max(2, text.split("\n").length)}
                      value={text}
                      autoFocus={id === activeId}
                      onChange={(event) => edit(id, event.target.value)}
                      placeholder="Explique o que você fez e por quê"
                      className={inputClass}
                    />
                    {text.includes("$") && <Markdown source={text} />}
                  </>
                )}
                <div aria-live="polite">
                  {attempt?.stepId === id && attempt.verdict && (
                    <VerdictNote verdict={attempt.verdict} />
                  )}
                </div>
              </div>
              <button
                type="button"
                aria-label={`Remover passo ${i + 1}`}
                title="Remover passo"
                onClick={() => remove(id)}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-muted hover:text-danger pointer-coarse:size-11"
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => add(newStep("math"))}>
          <Sigma size={16} aria-hidden="true" />
          Digitar conta
        </Button>
        <Button onClick={() => setWriting(true)}>
          <PenLine size={16} aria-hidden="true" />
          Escrever conta à mão
        </Button>
        <Button onClick={() => add(newStep("text"))}>
          <Type size={16} aria-hidden="true" />
          Explicar
        </Button>
      </div>
      {solutionName && <p className="text-sm text-muted">
        Quando chegar à solução, escreva {solutionName} = … e clique em Conferir: ela é testada na
        equação e aparece no gráfico.
      </p>}
      {writing && (
        <HandwritingDialog
          purpose="step"
          onClose={() => setWriting(false)}
          onUse={(latex) => {
            setWriting(false);
            add(newStep("math", latex));
          }}
        />
      )}
    </div>
  );
}
