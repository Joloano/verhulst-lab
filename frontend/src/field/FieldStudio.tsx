import { Send, Undo2 } from "lucide-react";
import { type FormEvent, useState } from "react";

import {
  type Classroom,
  createSubmission,
  type Exercise,
  type Submission,
  type User,
} from "../api/classrooms";
import { MathField } from "../math/MathField";
import { MathView } from "../math/MathView";
import { useProblemChoice } from "../rounds/problemChoice";
import { PublishFields } from "../rounds/PublishFields";
import { readDraft, useSavedDraft } from "../studio/draft";
import { ExerciseStatement, RecoveredNotice } from "../studio/notices";
import type { StudioSeed } from "../studio/seed";
import { StepsEditor } from "../studio/StepsEditor";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, FormError, inputClass } from "../ui/form";
import { useAction } from "../ui/hooks";
import { Tabs } from "../ui/Tabs";
import { FieldGraph } from "./FieldGraph";
import { EQUATIONS, type FieldSnapshot, HEAT, restoreField, SHAPES, WAVE } from "./snapshot";
import { useField } from "./useField";

const MODELS = [
  { id: "heat", label: "Calor em uma barra" },
  { id: "wave", label: "Corda vibrante" },
] as const;

interface Work {
  title: string;
  steps: string;
  field: FieldSnapshot;
}

function restoreWork(value: unknown): Work | null {
  const saved = value as Partial<Work> | null;
  const field = restoreField(saved);
  if (!field || typeof saved?.title !== "string" || typeof saved.steps !== "string") return null;
  return { title: saved.title, steps: saved.steps, field };
}

function Slider(props: {
  name: string;
  meaning: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const { name, meaning, value, min, max, step, onChange } = props;
  return (
    <div className="grid grid-cols-[8.5rem_1fr_5.5rem] items-center gap-3 py-1">
      <span aria-hidden="true" className="leading-tight">
        <span className="num text-sm font-medium">{name}</span>
        <span className="block text-xs text-muted">{meaning}</span>
      </span>
      <input
        type="range"
        aria-label={meaning}
        min={Math.min(min, value)}
        max={Math.max(max, value)}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        className="w-full accent-accent"
      />
      <input
        key={value}
        type="number"
        aria-label={`${meaning}, valor exato`}
        step="any"
        defaultValue={value}
        onBlur={(event) => {
          const next = event.target.valueAsNumber;
          if (Number.isFinite(next) && next > 0) onChange(next);
          else event.target.value = String(value);
        }}
        className="num field-exact h-7 w-full rounded border border-control bg-surface px-2 text-right text-sm"
      />
    </div>
  );
}

function SendDialog(props: {
  user: User;
  classroom: Classroom;
  exercise: Exercise | null;
  work: Work;
  onClose: () => void;
  onSent: (submission: Submission) => void;
}) {
  const { user, classroom, exercise, work, onClose, onSent } = props;
  const { pending, error, run } = useAction();
  const problem = useProblemChoice({
    user,
    classroom,
    exercise,
    question: "É a solução de qual problema?",
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      onSent(
        await createSubmission(classroom.id, {
          kind: "INTERACTIVE",
          title: String(form.get("title") ?? "").trim(),
          exercise_id: problem.exercise?.id ?? null,
          visibility: form.has("private") ? "PRIVATE" : "CLASS_FEED",
          steps_md: work.steps,
          theory_md: String(form.get("theory") ?? "").trim(),
          params_json: JSON.stringify({ field: work.field }),
        }),
      );
    });
  }

  return (
    <Dialog title="Publicar no mural" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Título">
          <input
            name="title"
            required
            maxLength={160}
            defaultValue={work.title}
            className={inputClass}
          />
        </Field>
        {problem.field}
        <PublishFields round={problem.exercise?.round ?? null} />
        <FormError message={error} />
        <Button type="submit" variant="primary" disabled={pending || !problem.ready}>
          {pending ? "Publicando…" : "Publicar"}
        </Button>
      </form>
    </Dialog>
  );
}

interface Props {
  user: User;
  /** Sem turma, dá para estudar, mas não para publicar. */
  classroom: Classroom | undefined;
  seed: StudioSeed;
  onSent: (submission: Submission) => void;
  /** Volta ao Estúdio de equações ordinárias. */
  onLeave: () => void;
}

/** Estúdio das equações parciais: a solução depende da posição e do tempo. */
export function FieldStudio({ user, classroom, seed, onSent, onLeave }: Props) {
  const { exercise } = seed;
  const key = classroom ? `verhulst.field.${user.id}.${classroom.id}.${seed.draft}` : null;
  const start: Work = { title: seed.title, steps: seed.steps, field: seed.field ?? HEAT };
  const [draft, setDraft] = useState(() => readDraft(key, restoreWork));
  const [work, setWork] = useState(draft ?? start);
  const clearDraft = useSavedDraft(key, work, start);
  const [sending, setSending] = useState(false);
  const { field } = work;
  const { result, error } = useField(field);

  const change = (next: Partial<FieldSnapshot>) =>
    setWork((current) => ({ ...current, field: { ...current.field, ...next } }));

  const isHeat = field.model === "heat";
  return (
    <div className="flex flex-col gap-3 p-3 lg:h-full lg:px-4">
      <div className="flex flex-wrap items-center gap-2 border border-border bg-surface px-3 py-2">
        <input
          aria-label="Título da resolução"
          placeholder="Título da resolução"
          value={work.title}
          onChange={(event) => setWork({ ...work, title: event.target.value })}
          className="h-9 min-w-full flex-1 rounded border border-border px-2 text-sm font-medium placeholder:font-normal placeholder:text-muted sm:min-w-48"
        />
        <Button onClick={onLeave}>
          <Undo2 size={16} aria-hidden="true" />
          Equações ordinárias
        </Button>
        {classroom && (
          <Button variant="primary" disabled={!result} onClick={() => setSending(true)}>
            <Send size={16} aria-hidden="true" />
            Publicar no mural
          </Button>
        )}
      </div>
      {draft && (
        <RecoveredNotice
          onDiscard={() => {
            setDraft(null);
            setWork(start);
          }}
        />
      )}
      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
        <section
          aria-label="Resolução"
          className="min-w-0 divide-y divide-border border border-border bg-surface lg:overflow-y-auto"
        >
          {exercise && <ExerciseStatement exercise={exercise} />}
          <div className="px-4 pb-3">
            <Tabs
              label="Problema"
              options={MODELS}
              value={field.model}
              onChange={(model) =>
                setWork({ ...work, field: model === "heat" ? HEAT : WAVE })
              }
            />
            <MathView latex={EQUATIONS[field.model]} display />
            <p className="text-sm text-muted">
              {isHeat
                ? "u(x, t) é a temperatura no ponto x e no instante t."
                : "u(x, t) é o deslocamento da corda, presa nas pontas e solta do repouso."}
            </p>
          </div>
          <div className="space-y-2 px-4 py-3">
            <h2 className="text-sm font-medium">
              {isHeat ? "Temperatura inicial, f(x)" : "Forma inicial, f(x)"}
            </h2>
            <select
              aria-label="Forma inicial"
              value={field.shape}
              onChange={(event) =>
                change({ shape: event.target.value as FieldSnapshot["shape"] })
              }
              className={inputClass}
            >
              {SHAPES.filter(({ id }) => isHeat || !["constant", "half"].includes(id)).map(
                ({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ),
              )}
            </select>
            {field.shape === "custom" ? (
              <MathField
                label="Forma inicial f(x)"
                value={field.latex}
                onChange={(latex) => change({ latex })}
                invalid={error !== null}
                palette
              />
            ) : (
              <Slider
                name="A"
                meaning={isHeat ? "temperatura" : "altura"}
                value={field.height}
                min={isHeat ? 1 : 0.1}
                max={isHeat ? 200 : 5}
                step={isHeat ? 1 : 0.1}
                onChange={(height) => change({ height })}
              />
            )}
            {field.shape === "peak" && (
              <Slider
                name="p/L"
                meaning="posição do bico"
                value={field.peak}
                min={0.05}
                max={0.95}
                step={0.05}
                onChange={(peak) => change({ peak: Math.min(0.95, Math.max(0.05, peak)) })}
              />
            )}
            {isHeat && (
              <fieldset className="text-sm">
                <legend className="font-medium">Pontas da barra</legend>
                {(
                  [
                    ["fixed", "No gelo: u = 0"],
                    ["insulated", "Isoladas: o calor não sai"],
                  ] as const
                ).map(([id, label]) => (
                  <label key={id} className="mr-4 inline-flex items-center gap-1.5 py-1">
                    <input
                      type="radio"
                      name="ends"
                      className="accent-accent"
                      checked={field.ends === id}
                      onChange={() => change({ ends: id })}
                    />
                    {label}
                  </label>
                ))}
              </fieldset>
            )}
            <FormError message={error} />
          </div>
          <div className="px-4 py-3">
            <h2 className="mb-1 text-sm font-medium">Parâmetros</h2>
            <Slider
              name={isHeat ? "α" : "c"}
              meaning={isHeat ? "difusividade" : "velocidade da onda"}
              value={field.speed}
              min={isHeat ? 0.05 : 0.05}
              max={isHeat ? 2 : 1}
              step={isHeat ? 0.01 : 0.001}
              onChange={(speed) => change({ speed })}
            />
            <Slider
              name="L"
              meaning="comprimento"
              value={field.length}
              min={isHeat ? 5 : 0.2}
              max={isHeat ? 100 : 2}
              step={isHeat ? 1 : 0.01}
              onChange={(length) => change({ length })}
            />
            <Slider
              name="t_max"
              meaning="tempo final"
              value={field.tMax}
              min={1}
              max={isHeat ? 1000 : 50}
              step={isHeat ? 1 : 0.1}
              onChange={(tMax) => change({ tMax })}
            />
            <Slider
              name="N"
              meaning="termos da série"
              value={field.terms}
              min={1}
              max={50}
              step={1}
              onChange={(terms) => change({ terms: Math.min(50, Math.round(terms)) })}
            />
            <Slider
              name={isHeat ? "αΔt/Δx²" : "cΔt/Δx"}
              meaning="passo da malha"
              value={field.ratio}
              min={0.1}
              max={isHeat ? 0.6 : 1.1}
              step={0.05}
              onChange={(ratio) => change({ ratio: Math.min(1.2, ratio) })}
            />
          </div>
          <div className="px-4 pt-3 pb-4">
            <h2 className="mb-2 text-sm font-medium">Passos da resolução</h2>
            <StepsEditor
              value={work.steps}
              onChange={(steps) => setWork((current) => ({ ...current, steps }))}
            />
          </div>
        </section>
        <section
          aria-label="Laboratório gráfico"
          className="min-w-0 border border-border bg-surface lg:overflow-y-auto"
        >
          {result ? (
            <FieldGraph snapshot={field} result={result} />
          ) : (
            <p className="p-4 text-sm text-muted">
              {error ? "Corrija f(x) para ver a solução." : "Lendo f(x)…"}
            </p>
          )}
        </section>
      </div>
      {sending && classroom && (
        <SendDialog
          user={user}
          classroom={classroom}
          exercise={exercise}
          work={work}
          onClose={() => setSending(false)}
          onSent={(submission) => {
            clearDraft();
            onSent(submission);
          }}
        />
      )}
    </div>
  );
}
