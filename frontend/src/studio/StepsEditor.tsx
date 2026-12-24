import { Check, CircleAlert, ListChecks, PenLine, Sigma, Trash2, Type, X } from "lucide-react";
import { useState } from "react";

import type { Verdict } from "../lab/verdict";
import { formatList } from "../format";
import { Markdown } from "../math/Markdown";
import { MathField } from "../math/MathField";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/form";
import { HandwritingDialog } from "../writing/HandwritingDialog";
import { newStep, parseSteps, serializeSteps, type Step } from "./steps";
import type { StepCheck } from "./useStepCheck";

const TONES = {
  correct: { icon: Check, className: "border-stable" },
  partial: { icon: CircleAlert, className: "border-curve-euler" },
  wrong: { icon: X, className: "border-danger" },
  unsupported: { icon: CircleAlert, className: "border-control" },
} as const;

function VerdictNote(props: { number: number; verdict: Verdict; isFull: boolean }) {
  const { number, verdict, isFull } = props;
  const { icon: Icon, className } = TONES[verdict.status];
  return (
    <div className={`mt-2 border-l-4 bg-surface-muted px-3 py-2 text-sm ${className}`}>
      <p className="flex items-center gap-1.5 font-medium">
        <Icon size={16} aria-hidden="true" />
        <span className="sr-only">Passo {number}: </span>
        {verdict.title}
      </p>
      {isFull && <p className="mt-0.5">{verdict.detail}</p>}
      {isFull && verdict.curve && (
        <p className="mt-0.5 text-muted">Compare com a curva “Sua solução” no gráfico.</p>
      )}
    </div>
  );
}

/** O que dizer da resolução inteira: onde ela deixa de valer, ou que não deixa. */
function summaryOf(numbers: ReadonlyMap<Verdict["status"], number[]>): string {
  const [wrong] = numbers.get("wrong") ?? [];
  if (wrong) return `O passo ${wrong} é o primeiro que deixa de valer. Comece por ele.`;
  const unknown = numbers.get("unsupported") ?? [];
  if (unknown.length === 0 && !numbers.has("partial")) return "Todos os passos conferem.";
  const steps = `${unknown.length > 1 ? "os passos" : "o passo"} ${formatList(unknown)}`;
  return `Nenhum erro encontrado.${unknown.length > 0 ? ` Não deu para conferir ${steps}.` : ""}`;
}

interface Props {
  /** Markdown com as contas entre `$$`. */
  value: string;
  onChange: (value: string) => void;
  attempt: StepCheck;
  /** O que dá para conferir. */
  hint: string;
}

export function StepsEditor({ value, onChange, attempt, hint }: Props) {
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

  const { verdicts, pending, focus } = attempt;
  const accounts = steps.filter(({ kind, value: text }) => kind === "math" && text.trim());
  const numbers = new Map<Verdict["status"], number[]>();
  steps.forEach(({ id }, i) => {
    const status = verdicts.get(id)?.status;
    if (status) numbers.set(status, [...(numbers.get(status) ?? []), i + 1]);
  });
  const isAllChecked = accounts.length > 1 && accounts.every(({ id }) => verdicts.has(id));
  const firstWrong = steps[(numbers.get("wrong")?.[0] ?? 0) - 1]?.id;

  function edit(id: number, text: string) {
    attempt.forget(id);
    commit(steps.map((step) => (step.id === id ? { ...step, value: text } : step)));
  }

  function remove(id: number) {
    attempt.forget(id);
    commit(steps.filter((step) => step.id !== id));
  }

  /** Conferidos todos, o que está certo e os erros que vêm depois do primeiro ficam em uma linha. */
  function verdictNote(id: number, number: number) {
    const verdict = verdicts.get(id);
    if (!verdict) return null;
    const isShort = verdict.status === "correct" || (verdict.status === "wrong" && id !== firstWrong);
    return <VerdictNote number={number} verdict={verdict} isFull={id === focus || !isShort} />;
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
                  <MathField
                    label={`Passo ${i + 1}, conta`}
                    value={text}
                    onChange={(next) => edit(id, next)}
                    onEnter={() => add(newStep("math"))}
                    autoFocus={id === activeId}
                    palette={id === activeId}
                  />
                ) : (
                  <textarea
                    aria-label={`Passo ${i + 1}, explicação`}
                    rows={Math.max(2, text.split("\n").length)}
                    value={text}
                    autoFocus={id === activeId}
                    onChange={(event) => edit(id, event.target.value)}
                    placeholder="Explique o que você fez e por quê"
                    className={inputClass}
                  />
                )}
                <div className="mt-1.5 flex items-start gap-2">
                  {kind === "math" ? (
                    <Button
                      size="sm"
                      aria-label={`Conferir passo ${i + 1}`}
                      disabled={!text.trim() || pending.has(id)}
                      onClick={() => attempt.check([{ id, value: text }])}
                    >
                      <Check size={14} aria-hidden="true" />
                      {pending.has(id) ? "Conferindo…" : "Conferir"}
                    </Button>
                  ) : (
                    <div className="min-w-0 flex-1">
                      {text.includes("$") && <Markdown source={text} />}
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={`Remover passo ${i + 1}`}
                    title="Remover passo"
                    onClick={() => remove(id)}
                    className="ml-auto inline-flex size-8 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-muted hover:text-danger pointer-coarse:size-11"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
                <div aria-live="polite">{verdictNote(id, i + 1)}</div>
              </div>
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
        {accounts.length > 1 && (
          <Button disabled={pending.size > 0} onClick={() => attempt.check(accounts)}>
            <ListChecks size={16} aria-hidden="true" />
            Conferir todos os passos
          </Button>
        )}
      </div>
      <p role="status" className={isAllChecked ? "text-sm font-medium" : "sr-only"}>
        {isAllChecked && summaryOf(numbers)}
      </p>
      <p className="text-sm text-muted">{hint}</p>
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
