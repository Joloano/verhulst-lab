import { Undo2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

import type { Classroom, Submission, User } from "../api/classrooms";
import type { StepModel } from "../api/math";
import { useReadOnly } from "../classroom/readOnly";
import { checkCoefficients, COEFFICIENT_HINT } from "../lab/fourier";
import { MathField } from "../math/MathField";
import { MathView } from "../math/MathView";
import { DraftGate, DraftLabel, DraftNotice, type OpenDraft, useDraft } from "../studio/DraftGate";
import { ExerciseStatement, RecoveredNotice } from "../studio/notices";
import { composeStudy } from "../studio/publish";
import { ReportActions } from "../studio/ReportActions";
import { SaveGraphDialog } from "../studio/SaveGraphDialog";
import type { StudioSeed } from "../studio/seed";
import { SendDialog } from "../studio/SendDialog";
import { StepsEditor } from "../studio/StepsEditor";
import { type ReadStep, useStepCheck } from "../studio/useStepCheck";
import { Button } from "../ui/Button";
import { FormError, inputClass } from "../ui/form";
import { Tabs } from "../ui/Tabs";
import { FieldGraph } from "./FieldGraph";
import { InstantsPanel } from "./InstantsPanel";
import { fieldReport, instantsFigure } from "./report";
import { EQUATIONS, type FieldSnapshot, HEAT, restoreField, SHAPES, WAVE } from "./snapshot";
import { useField } from "./useField";

const MODELS = [
  { id: "heat", label: "Calor em uma barra" },
  { id: "wave", label: "Corda vibrante" },
] as const;

const VIEWS = [
  { id: "motion", label: "Animação" },
  { id: "instants", label: "Instantes sobrepostos" },
] as const;

/** u depende de x e de t; nas contas dos coeficientes, a integral é em x. */
const SUBJECT: StepModel = {
  equation_type: "ODE_1ST",
  dependent_var: "u",
  independent_var: "x",
  detected_parameters: [],
};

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

interface Props {
  user: User;
  /** Sem turma, dá para estudar, mas não para publicar. */
  classroom: Classroom | undefined;
  seed: StudioSeed;
  onSent: (submission: Submission) => void;
  onGraphSaved: () => void;
  /** Volta ao Estúdio de equações ordinárias. */
  onLeave: () => void;
}

/** Estúdio das equações parciais: a solução depende da posição e do tempo. */
export function FieldStudio(props: Props) {
  const { user, classroom, seed } = props;
  return (
    <DraftGate
      place={classroom ? { userId: user.id, classroomId: classroom.id, slot: seed.draft } : null}
      start={{ title: seed.title, steps: seed.steps, field: seed.field ?? HEAT }}
      restore={restoreWork}
    >
      {(draft) => <Desk {...props} draft={draft} />}
    </DraftGate>
  );
}

function Desk(props: Props & { draft: OpenDraft<Work> }) {
  const { user, classroom, seed, onSent, onGraphSaved, onLeave } = props;
  const { opened, start } = props.draft;
  const { exercise } = seed;
  const readOnly = useReadOnly();
  const correcting = seed.submission?.author.id === user.id ? seed.submission : null;
  const [found, setFound] = useState(opened.work !== start);
  const [work, setWork] = useState(opened.work);
  const draft = useDraft(props.draft, work);
  const [dialog, setDialog] = useState<"send" | "save" | null>(null);
  const [view, setView] = useState<(typeof VIEWS)[number]["id"]>("motion");
  const { field, title, steps } = work;
  const { result, error } = useField(field);
  const statement = exercise?.statement_md ?? "";
  const report = useMemo(
    () => result && fieldReport(field, result, { title, statement, steps }),
    [field, result, title, statement, steps],
  );
  const { height, length, speed, peak, ends } = field;
  const coefs = result?.coefs;
  const judge = useCallback(
    ({ parsed, failure }: ReadStep) =>
      parsed && coefs
        ? checkCoefficients(parsed, {
            coefs,
            first: ends === "fixed" ? 1 : 0,
            values: { A: height, h: height, L: length, p: peak * length, c: speed, alpha: speed },
          })
        : ({
            status: "unsupported",
            title: "Este passo não dá para conferir",
            detail: [failure, COEFFICIENT_HINT].filter(Boolean).join(" "),
            curve: null,
          } as const),
    [coefs, ends, height, length, peak, speed],
  );
  const attempt = useStepCheck(SUBJECT, judge);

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
        <DraftLabel draft={draft} />
        <Button onClick={onLeave}>
          <Undo2 size={16} aria-hidden="true" />
          Equações ordinárias
        </Button>
        <ReportActions
          report={report}
          canShare={Boolean(classroom) && !readOnly}
          sendLabel={correcting && !correcting.locked ? "Salvar correção" : "Publicar no mural"}
          onSave={() => setDialog("save")}
          onSend={() => setDialog("send")}
        />
      </div>
      <DraftNotice draft={draft} />
      {found && (
        <RecoveredNotice
          onDiscard={() => {
            setFound(false);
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
              attempt={attempt}
              hint={COEFFICIENT_HINT}
            />
          </div>
        </section>
        <section
          aria-label="Laboratório gráfico"
          className="min-w-0 border border-border bg-surface lg:overflow-y-auto"
        >
          {result ? (
            <>
              <Tabs label="Gráfico" options={VIEWS} value={view} onChange={setView} />
              {view === "motion" ? (
                <FieldGraph snapshot={field} result={result} />
              ) : (
                <InstantsPanel
                  snapshot={field}
                  figure={instantsFigure(field, result)}
                  onChange={(instants) => change({ instants })}
                />
              )}
            </>
          ) : (
            <p className="p-4 text-sm text-muted">
              {error ? "Corrija f(x) para ver a solução." : "Lendo f(x)…"}
            </p>
          )}
        </section>
      </div>
      {dialog === "send" && classroom && report && (
        <SendDialog
          user={user}
          classroom={classroom}
          exercise={exercise}
          correcting={correcting}
          title={title}
          compose={(kind, text) =>
            composeStudy(report, { params_json: JSON.stringify({ field }) }, kind, text)
          }
          onClose={() => setDialog(null)}
          onSent={(submission) => {
            draft.finish();
            onSent(submission);
          }}
        />
      )}
      {dialog === "save" && classroom && report && (
        <SaveGraphDialog
          user={user}
          classroom={classroom}
          exercise={exercise}
          report={report}
          study={{ confirmed_latex: EQUATIONS[field.model], params: { field }, viewConfig: {} }}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            onGraphSaved();
          }}
        />
      )}
    </div>
  );
}
