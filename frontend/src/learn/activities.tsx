import { Eraser } from "lucide-react";
import { type FormEvent, type PointerEvent, type ReactNode, useId, useRef, useState } from "react";

import { errorMessage } from "../api/client";
import { parseEquation } from "../api/math";
import { formatNumber } from "../format";
import { MathField } from "../math/MathField";
import { Markdown } from "../math/Markdown";
import { Button } from "../ui/Button";
import { FormError, inputClass } from "../ui/form";
import { Chart, locate } from "./Chart";
import {
  checkEquation,
  checkEuler,
  checkHarvest,
  checkNumber,
  eulerError,
  eulerTrajectory,
  FIT_LIMIT,
  harvestTrajectory,
  lakeSolution,
  parseNumber,
  type Verdict,
  yeastError,
} from "./check";
import { YEAST } from "./content";
import {
  completeDrawing,
  coverage,
  type Drawing,
  drawSegment,
  EMPTY_DRAWING,
  readDrawing,
  readText,
  SHAPES,
  SKETCH,
  SKETCH_TIMES,
} from "./sketch";
import type {
  ChoiceStep,
  CompareStep,
  EquationStep,
  ExperimentStep,
  NumberStep,
  OpenStep,
  SketchStep,
} from "./types";
import { logisticSolution } from "../engine/integrators";

export interface Attempt {
  answer: unknown;
  label: string;
  /** `null` quando não há certo ou errado. */
  verdict: Verdict | null;
}

interface ActivityProps<S> {
  step: S;
  previous: unknown;
  onAttempt: (attempt: Attempt) => void;
}

const Submit = ({
  children = "Conferir",
  disabled = false,
}: {
  children?: ReactNode;
  disabled?: boolean;
}) => (
  <Button type="submit" variant="primary" disabled={disabled}>
    {children}
  </Button>
);

export function ChoiceActivity({ step, onAttempt }: ActivityProps<ChoiceStep>) {
  const [selected, setSelected] = useState<number | null>(null);
  const name = useId();

  function submit(event: FormEvent) {
    event.preventDefault();
    const option = selected === null ? undefined : step.options[selected];
    if (!option) return;
    onAttempt({
      answer: { option: selected },
      label: option.text,
      verdict: { correct: option.correct === true, feedback: option.feedback },
    });
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset>
        <legend className="sr-only">Alternativas</legend>
        {step.options.map((option, i) => (
          <label
            key={option.text}
            className="-mt-px flex cursor-pointer items-center gap-3 border border-border px-3 py-1 hover:bg-surface-muted has-checked:bg-surface-muted"
          >
            <input
              type="radio"
              name={name}
              checked={selected === i}
              onChange={() => setSelected(i)}
              className="accent-accent"
            />
            <Markdown source={option.text} />
          </label>
        ))}
      </fieldset>
      <Submit disabled={selected === null} />
    </form>
  );
}

export function NumberActivity({ step, onAttempt }: ActivityProps<NumberStep>) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = parseNumber(text);
    setError(value === null ? "Escreva um número, como 12,5." : null);
    if (value === null) return;
    onAttempt({ answer: { value }, label: text.trim(), verdict: checkNumber(step, value) });
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <input
          aria-label={`Sua resposta${step.unit && `, em ${step.unit}`}`}
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={`${inputClass} num h-9 max-w-32 text-right`}
        />
        <span className="text-sm">{step.unit}</span>
        <Submit disabled={!text.trim()} />
      </div>
      <FormError message={error} />
    </form>
  );
}

export function EquationActivity({ step, onAttempt }: ActivityProps<EquationStep>) {
  const [latex, setLatex] = useState(step.start);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const parsed = await parseEquation(latex);
      onAttempt({ answer: { latex }, label: `$${latex}$`, verdict: checkEquation(step, parsed) });
    } catch (failure) {
      // Erro de escrita não conta como tentativa: a pessoa ainda não respondeu.
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3">
      <MathField label="Sua equação" value={latex} onChange={setLatex} invalid={error !== null} />
      <FormError message={error} />
      <Submit disabled={pending}>{pending ? "Lendo…" : "Conferir"}</Submit>
    </form>
  );
}

const lakeAxes = {
  xMax: SKETCH.tMax,
  yMax: SKETCH.yMax,
  xLabel: "anos",
  yLabel: "mil peixes",
} as const;

export function SketchActivity({ previous, onAttempt }: ActivityProps<SketchStep>) {
  const [drawing, setDrawing] = useState<Drawing>(readDrawing(previous) ?? EMPTY_DRAWING);
  const last = useRef<{ t: number; y: number } | null>(null);
  const ready = coverage(drawing) >= 0.7;

  function start(event: PointerEvent<SVGSVGElement>) {
    const point = locate(event, SKETCH.tMax, SKETCH.yMax);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = point;
    setDrawing((current) => drawSegment(current, point, point));
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const from = last.current;
    const to = from && locate(event, SKETCH.tMax, SKETCH.yMax);
    if (!from || !to) return;
    last.current = to;
    setDrawing((current) => drawSegment(current, from, to));
  }

  const drawn = drawing.flatMap((y, i) => (y === null ? [] : [{ t: SKETCH_TIMES[i] ?? 0, y }]));
  return (
    <div className="space-y-3">
      <Chart
        {...lakeAxes}
        label="Área para desenhar a sua previsão"
        legend={false}
        lines={[
          {
            t: drawn.map((p) => p.t),
            y: drawn.map((p) => p.y),
            color: "var(--accent)",
            label: "Sua previsão",
          },
        ]}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={() => {
          last.current = null;
        }}
      >
        {drawn.length === 0 && (
          <text
            x="350"
            y="160"
            textAnchor="middle"
            fontSize="16"
            fill="var(--muted)"
            pointerEvents="none"
          >
            Desenhe aqui, da esquerda para a direita
          </text>
        )}
      </Chart>
      <details>
        <summary className="text-sm">Prefiro escolher uma forma pronta</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          {SHAPES.map(({ id, label, f }) => (
            <Button key={id} size="sm" onClick={() => setDrawing(SKETCH_TIMES.map(f))}>
              {label}
            </Button>
          ))}
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          disabled={!ready}
          onClick={() =>
            onAttempt({
              answer: { points: completeDrawing(drawing).map((y) => Math.round(y * 10) / 10) },
              label: "",
              verdict: null,
            })
          }
        >
          Guardar previsão
        </Button>
        <Button disabled={drawn.length === 0} onClick={() => setDrawing(EMPTY_DRAWING)}>
          <Eraser size={16} aria-hidden="true" />
          Apagar
        </Button>
        {!ready && drawn.length > 0 && (
          <span className="text-sm text-muted">Leve o traço até perto de 20 anos.</span>
        )}
      </div>
    </div>
  );
}

const MIN_TEXT = 15;

function TextForm(props: { initial: string; placeholder: string; onSend: (text: string) => void }) {
  const [text, setText] = useState(props.initial);
  const size = text.trim().length;
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSend(text.trim());
      }}
    >
      <textarea
        aria-label="Sua resposta"
        rows={5}
        maxLength={3000}
        placeholder={props.placeholder}
        value={text}
        onChange={(event) => setText(event.target.value)}
        className={inputClass}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Submit disabled={size < MIN_TEXT}>Enviar resposta</Submit>
        {size > 0 && size < MIN_TEXT && (
          <span className="text-sm text-muted">Conte um pouco mais.</span>
        )}
      </div>
    </form>
  );
}

export const OpenActivity = ({ step, previous, onAttempt }: ActivityProps<OpenStep>) => (
  <TextForm
    initial={readText(previous)}
    placeholder={step.placeholder}
    onSend={(text) => onAttempt({ answer: { text }, label: "", verdict: null })}
  />
);

export function PredictionChart({ drawing }: { drawing: number[] | null }) {
  const model = {
    t: SKETCH_TIMES,
    y: SKETCH_TIMES.map(lakeSolution),
    color: "var(--curve-rk4)",
    label: "Modelo logístico",
  };
  const own = drawing && {
    t: SKETCH_TIMES,
    y: drawing,
    color: "var(--curve-euler)",
    dashed: true,
    label: "Sua previsão",
  };
  return (
    <Chart
      {...lakeAxes}
      label="Sua previsão e o modelo logístico"
      lines={own ? [own, model] : [model]}
    />
  );
}

export function CompareActivity({
  previous,
  drawing,
  onAttempt,
}: ActivityProps<CompareStep> & { drawing: number[] | null }) {
  return (
    <div className="space-y-3">
      <PredictionChart drawing={drawing} />
      {!drawing && (
        <p className="text-sm text-muted">
          Você não guardou uma previsão na primeira aula. Compare com o que imaginava.
        </p>
      )}
      <TextForm
        initial={readText(previous)}
        placeholder="Acertei que… Eu mudaria… porque…"
        onSend={(text) => onAttempt({ answer: { text }, label: "", verdict: null })}
      />
    </div>
  );
}

interface SliderProps {
  name: string;
  meaning: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}

const Slider = ({ name, meaning, value, min, max, step, unit, onChange }: SliderProps) => (
  <label className="grid grid-cols-[7rem_1fr_7rem] items-center gap-3 text-sm">
    <span className="leading-tight">
      <span className="num font-medium">{name}</span>
      <span className="block text-xs text-muted">{meaning}</span>
    </span>
    <input
      type="range"
      aria-label={`${name}, ${meaning}`}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      className="w-full accent-accent"
    />
    <output className="num text-right">
      {formatNumber(value)} {unit}
    </output>
  </label>
);

const range = (max: number, count = 160) =>
  Array.from({ length: count + 1 }, (_, i) => (i * max) / count);

function FitExperiment({ onAttempt }: { onAttempt: (attempt: Attempt) => void }) {
  const [r, setR] = useState(0.3);
  const [K, setK] = useState(500);
  const error = yeastError(r, K);
  const curve = logisticSolution(r, K, YEAST[0]);
  const times = range(18);
  return (
    <>
      <Chart
        label="Medidas da levedura e curva logística ajustada"
        xMax={18}
        yMax={800}
        xLabel="horas"
        yLabel="biomassa"
        points={YEAST.map((y, t) => ({ t, y }))}
        lines={[{ t: times, y: times.map(curve), color: "var(--curve-rk4)", label: "Modelo" }]}
      />
      <Slider
        name="r"
        meaning="por hora"
        value={r}
        min={0.1}
        max={1}
        step={0.01}
        unit=""
        onChange={setR}
      />
      <Slider
        name="K"
        meaning="capacidade"
        value={K}
        min={300}
        max={800}
        step={5}
        unit=""
        onChange={setK}
      />
      <p className="text-sm">
        Erro típico: <strong className="num">{formatNumber(error)}</strong>
      </p>
      <Button
        variant="primary"
        onClick={() =>
          onAttempt({
            answer: { r, K },
            label: `r = ${formatNumber(r)}; K = ${formatNumber(K)}`,
            verdict: {
              correct: error <= FIT_LIMIT,
              feedback:
                error <= FIT_LIMIT
                  ? "Ótimo ajuste!"
                  : `O erro ainda é ${formatNumber(error)}. ${K < 645 || K > 690 ? "Olhe o final da curva: o $K$ está bom?" : "O final está bom. Ajuste o $r$."}`,
            },
          })
        }
      >
        Conferir ajuste
      </Button>
    </>
  );
}

function HarvestExperiment({ onAttempt }: { onAttempt: (attempt: Attempt) => void }) {
  const [h, setH] = useState(5);
  const { t, y, collapsed } = harvestTrajectory(h);
  return (
    <>
      <Chart
        label="População do lago com pesca"
        xMax={100}
        yMax={120}
        xLabel="anos"
        yLabel="mil peixes"
        legend={false}
        lines={[
          {
            t,
            y,
            color: collapsed ? "var(--equilibrium-unstable)" : "var(--curve-rk4)",
            label: "População",
          },
        ]}
      />
      <p role="status" className="text-sm font-medium">
        {collapsed
          ? "O lago se esgota."
          : `O lago se mantém: ${formatNumber(y.at(-1) ?? 0)} mil peixes após 100 anos.`}
      </p>
      <Slider
        name="h"
        meaning="cota de pesca"
        value={h}
        min={0}
        max={20}
        step={0.5}
        unit="mil/ano"
        onChange={setH}
      />
      <Button
        variant="primary"
        onClick={() =>
          onAttempt({ answer: { h }, label: `h = ${formatNumber(h)}`, verdict: checkHarvest(h) })
        }
      >
        Esta é a cota limite
      </Button>
    </>
  );
}

function EulerExperiment({ onAttempt }: { onAttempt: (attempt: Attempt) => void }) {
  const [dt, setDt] = useState(1);
  const euler = eulerTrajectory(dt);
  const times = range(60);
  return (
    <>
      <Chart
        label="Euler e a solução exata"
        xMax={60}
        yMax={160}
        xLabel="anos"
        yLabel="mil peixes"
        lines={[
          {
            t: times,
            y: times.map(lakeSolution),
            color: "var(--curve-analytic)",
            dashed: true,
            label: "Solução exata",
          },
          { ...euler, color: "var(--curve-euler)", label: "Euler" },
        ]}
      />
      <Slider
        name="Δt"
        meaning="tamanho do passo"
        value={dt}
        min={0.5}
        max={5.5}
        step={0.25}
        unit="anos"
        onChange={setDt}
      />
      <p className="text-sm">
        Maior erro: <strong className="num">{formatNumber(eulerError(dt))}</strong> mil peixes
      </p>
      <Button
        variant="primary"
        onClick={() =>
          onAttempt({ answer: { dt }, label: `Δt = ${formatNumber(dt)}`, verdict: checkEuler(dt) })
        }
      >
        Aqui ele não se acomoda
      </Button>
    </>
  );
}

const EXPERIMENTS = { fit: FitExperiment, harvest: HarvestExperiment, euler: EulerExperiment };

export function ExperimentActivity({ step, onAttempt }: ActivityProps<ExperimentStep>) {
  const Experiment = EXPERIMENTS[step.experiment];
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{step.goal}</p>
      <Experiment onAttempt={onAttempt} />
    </div>
  );
}
