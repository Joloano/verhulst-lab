import { Eraser } from "lucide-react";
import { type FormEvent, type PointerEvent, type ReactNode, useId, useRef, useState } from "react";

import { errorMessage } from "../api/client";
import { parseEquation } from "../api/math";
import { MathField } from "../math/MathField";
import { Markdown } from "../math/Markdown";
import { Button } from "../ui/Button";
import { FormError, inputClass } from "../ui/form";
import { Chart, locate } from "./Chart";
import { checkEquation, checkNumber, parseNumber, type Verdict } from "./check";
import {
  completeDrawing,
  coverage,
  type Drawing,
  drawSegment,
  EMPTY_DRAWING,
  readDrawing,
  readText,
  timesOf,
} from "./sketch";
import type {
  ChoiceStep,
  CompareStep,
  EquationStep,
  NumberStep,
  OpenStep,
  PredictionSpace,
  SketchStep,
} from "./types";

export interface Attempt {
  answer: unknown;
  label: string;
  /** `null` quando não há certo ou errado. */
  verdict: Verdict | null;
}

export interface ActivityProps<S> {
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

export const axesOf = ({ tMax, yMin, yMax, xLabel, yLabel }: PredictionSpace) => ({
  xMax: tMax,
  yMin,
  yMax,
  xLabel,
  yLabel,
});

interface PredictionProps {
  /** Eixos, formas prontas e curva do modelo do percurso. */
  space: PredictionSpace;
}

export function SketchActivity({
  space,
  previous,
  onAttempt,
}: ActivityProps<SketchStep> & PredictionProps) {
  const axes = axesOf(space);
  const times = timesOf(space);
  const [drawing, setDrawing] = useState<Drawing>(readDrawing(previous) ?? EMPTY_DRAWING);
  const last = useRef<{ t: number; y: number } | null>(null);
  const ready = coverage(drawing) >= 0.7;

  function start(event: PointerEvent<SVGSVGElement>) {
    const point = locate(event, axes);
    if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = point;
    setDrawing((current) => drawSegment(current, space.tMax, point, point));
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const from = last.current;
    const to = from && locate(event, axes);
    if (!from || !to) return;
    last.current = to;
    setDrawing((current) => drawSegment(current, space.tMax, from, to));
  }

  const drawn = drawing.flatMap((y, i) => (y === null ? [] : [{ t: times[i] ?? 0, y }]));
  return (
    <div className="space-y-3">
      <Chart
        {...axes}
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
          {space.shapes.map(({ id, label, f }) => (
            <Button key={id} size="sm" onClick={() => setDrawing(times.map(f))}>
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
          <span className="text-sm text-muted">Leve o traço até perto do fim do gráfico.</span>
        )}
      </div>
    </div>
  );
}

const MIN_TEXT = 15;
export const MODEL_POINTS = 240;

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

function PredictionChart({ space, drawing }: PredictionProps & { drawing: number[] | null }) {
  // O traço tem poucos pontos; a curva do modelo, os que precisar para não ter quinas.
  const fine = Array.from({ length: MODEL_POINTS + 1 }, (_, i) => (i * space.tMax) / MODEL_POINTS);
  const model = {
    t: fine,
    y: fine.map(space.model.f),
    color: "var(--curve-rk4)",
    label: space.model.label,
  };
  const own = drawing && {
    t: timesOf(space),
    y: drawing,
    color: "var(--curve-euler)",
    dashed: true,
    label: "Sua previsão",
  };
  return (
    <Chart
      {...axesOf(space)}
      label={`Sua previsão e o ${space.model.label.toLowerCase()}`}
      lines={own ? [own, model] : [model]}
    />
  );
}

export function CompareActivity({
  space,
  previous,
  drawing,
  onAttempt,
}: ActivityProps<CompareStep> & PredictionProps & { drawing: number[] | null }) {
  return (
    <div className="space-y-3">
      <PredictionChart space={space} drawing={drawing} />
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
