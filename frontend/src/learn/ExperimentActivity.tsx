import { useState } from "react";

import { logisticSolution } from "../engine/integrators";
import { formatNumber } from "../format";
import { Button } from "../ui/Button";
import type { ActivityProps, Attempt } from "./activities";
import { Chart } from "./Chart";
import {
  averageThrows,
  BUMP,
  checkDamper,
  checkEuler,
  checkHarvest,
  DICE,
  eulerError,
  eulerTrajectory,
  expectedDice,
  FIT_LIMIT,
  harvestTrajectory,
  throwDice,
  wheelAfterBump,
  yeastError,
} from "./experiments";
import { lakeSolution, YEAST } from "./paths/logistic";
import type { ExperimentStep } from "./types";

interface ExperimentProps {
  /** O que a pessoa já fez, se voltou à etapa. */
  previous: unknown;
  onAttempt: (attempt: Attempt) => void;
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

function FitExperiment({ onAttempt }: ExperimentProps) {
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

function HarvestExperiment({ onAttempt }: ExperimentProps) {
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

function EulerExperiment({ onAttempt }: ExperimentProps) {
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

/** Lançamentos que cabem no gráfico. Quase todos terminam antes de treze. */
const MAX_THROWS = 20;

/** Uma série vira pontos; várias, uma linha por aluno e a média da turma. */
export function DiceChart({ series, label }: { series: readonly number[][]; label: string }) {
  const throws = range(MAX_THROWS, MAX_THROWS);
  const [only, ...others] = series;
  const isClass = others.length > 0;
  const average = isClass ? averageThrows(series) : [];
  return (
    <Chart
      label={label}
      xMax={MAX_THROWS}
      yMax={DICE.count}
      xLabel="lançamentos"
      yLabel="dados restantes"
      points={!isClass && only ? only.map((y, t) => ({ t, y })) : []}
      lines={[
        ...(isClass ? series : []).map((left, i) => ({
          t: left.map((_, n) => n),
          y: left,
          color: "color-mix(in srgb, var(--curve-euler) 55%, transparent)",
          isMinor: true,
          label: `Lançamentos ${i + 1}`,
        })),
        ...(isClass
          ? [
              {
                t: average.map((_, n) => n),
                y: average,
                color: "var(--curve-euler)",
                label: "Média da turma",
              },
            ]
          : []),
        {
          t: throws,
          y: throws.map(expectedDice),
          color: "var(--curve-rk4)",
          dashed: true,
          label: "Se saísse sempre 1/6",
        },
      ]}
    />
  );
}

function DiceExperiment({ onAttempt }: ExperimentProps) {
  const [left, setLeft] = useState<number[]>([DICE.count]);
  const now = left.at(-1) ?? 0;
  const before = left.at(-2);
  const throws = left.length - 1;
  const done = now < DICE.goal;
  return (
    <>
      <DiceChart series={[left]} label="Dados que restam depois de cada lançamento" />
      <p role="status" className="text-sm font-medium">
        {before === undefined
          ? `${DICE.count} dados na mesa.`
          : `Saíram ${before - now} de ${before}, ou ${formatNumber(Math.round((100 * (before - now)) / before))}%. Restam ${now}.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {done ? (
          <Button
            variant="primary"
            onClick={() =>
              onAttempt({
                answer: { left },
                label: `${throws} lançamentos`,
                verdict: {
                  correct: true,
                  feedback: `Em ${throws} lançamentos, sobraram ${now}. Se saísse sempre 1/6, sobrariam ${formatNumber(Math.round(expectedDice(throws)))}.`,
                },
              })
            }
          >
            Terminei
          </Button>
        ) : (
          <Button variant="primary" onClick={() => setLeft([...left, throwDice(now)])}>
            Lançar os {now} dados
          </Button>
        )}
        {throws > 0 && <Button onClick={() => setLeft([DICE.count])}>Recomeçar</Button>}
      </div>
    </>
  );
}

function DamperExperiment({ onAttempt }: ExperimentProps) {
  const [damping, setDamping] = useState(1000);
  const { t, y, overshoot, settled } = wheelAfterBump(damping);
  return (
    <>
      <Chart
        label="Posição da roda depois do buraco"
        xMax={BUMP.tMax}
        yMin={-BUMP.depth}
        yMax={BUMP.depth}
        xLabel="segundos"
        yLabel="posição (cm)"
        legend={false}
        lines={[{ t, y, color: "var(--curve-rk4)", label: "Roda" }]}
      />
      <p role="status" className="text-sm font-medium">
        {overshoot > 0
          ? `A roda passa ${formatNumber(Number(overshoot.toPrecision(2)))} cm do ponto.`
          : `A roda volta sem passar do ponto, em ${formatNumber(Math.round((settled ?? BUMP.tMax) * 100) / 100)} s.`}
      </p>
      <Slider
        name="b"
        meaning="amortecimento"
        value={damping}
        min={0}
        max={12_000}
        step={500}
        unit="kg/s"
        onChange={setDamping}
      />
      <Button
        variant="primary"
        onClick={() =>
          onAttempt({
            answer: { b: damping },
            label: `b = ${formatNumber(damping)}`,
            verdict: checkDamper(damping),
          })
        }
      >
        Este é o ideal
      </Button>
    </>
  );
}

const EXPERIMENTS = {
  fit: FitExperiment,
  harvest: HarvestExperiment,
  euler: EulerExperiment,
  dice: DiceExperiment,
  damper: DamperExperiment,
};

export function ExperimentActivity({ step, previous, onAttempt }: ActivityProps<ExperimentStep>) {
  const Experiment = EXPERIMENTS[step.experiment];
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{step.goal}</p>
      <Experiment previous={previous} onAttempt={onAttempt} />
    </div>
  );
}
