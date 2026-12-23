import { useState } from "react";

import type { ParameterSpec } from "../api/math";
import { parameterMeaning } from "./meanings";
import type { Laboratory } from "./useLaboratory";

/**
 * Ajusta a faixa à grandeza do problema: 0,067 e 9,8 não cabem no mesmo controle de -10 a 10.
 * Só muda faixas em que o valor inicial ficaria sem espaço ou sem precisão.
 */
export function fitRange(spec: ParameterSpec, reference: number): ParameterSpec {
  const size = Math.abs(reference);
  if (size === 0 || (size <= spec.max * 0.7 && spec.step <= size / 5)) return spec;
  const magnitude = 10 ** Math.floor(Math.log10(size));
  const max = Math.ceil((3 * size) / magnitude) * magnitude;
  return { ...spec, min: reference < 0 ? -max : 0, max, step: magnitude / 100 };
}

interface SliderProps {
  spec: ParameterSpec;
  meaning?: string | undefined;
  value: number;
  onChange: (value: number) => void;
}

function NumberSlider({ spec, meaning, value, onChange }: SliderProps) {
  // Fixa enquanto a pessoa arrasta: uma faixa que muda sob o dedo é impossível de controlar.
  const [range, setRange] = useState(() => fitRange(spec, value));
  const { name, min, max, step } = range;
  return (
    <div className="grid grid-cols-[7.5rem_1fr_5.5rem] items-center gap-3 py-1">
      <span aria-hidden="true" className="leading-tight">
        <span className="num text-sm font-medium">{name}</span>
        {meaning && <span className="block text-xs text-muted">{meaning}</span>}
      </span>
      <input
        type="range"
        aria-label={name}
        title={meaning}
        min={Math.min(min, value)}
        max={Math.max(max, value)}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        className="w-full accent-accent"
      />
      <input
        // Recria o campo quando o valor muda fora dele, sem atrapalhar "1." ou "-" ao digitar.
        key={value}
        type="number"
        aria-label={`${name}, valor exato`}
        step="any"
        defaultValue={value}
        onBlur={(event) => {
          const next = event.target.valueAsNumber;
          if (!Number.isFinite(next)) event.target.value = String(value);
          else if (next !== value) {
            onChange(next);
            setRange(fitRange(spec, next));
          }
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        className="num field-exact h-7 w-full rounded border border-control bg-surface px-2 text-right text-sm"
      />
    </div>
  );
}

export function Controls({ lab }: { lab: Laboratory }) {
  const { equation, snapshot, update, setValue } = lab;
  if (!equation) return null;
  const isOde = equation.equation_type !== "EXPLICIT_FN";
  const isMotion = equation.equation_type === "ODE_2ND";
  return (
    <div>
      {equation.detected_parameters.map((spec) => (
        <NumberSlider
          key={`${equation.rhs_expression}:${spec.name}`}
          spec={spec}
          meaning={parameterMeaning(equation, spec.name)}
          value={snapshot.values[spec.name] ?? spec.default}
          onChange={(value) => setValue(spec.name, value)}
        />
      ))}
      {isOde && (
        <>
          <NumberSlider
            key={`${equation.rhs_expression}:y0`}
            spec={{ name: `${equation.dependent_var}0`, default: 10, min: isMotion ? -20 : 0, max: isMotion ? 20 : 200, step: isMotion ? 0.1 : 0.5 }}
            meaning="valor inicial"
            value={snapshot.y0}
            onChange={(y0) => update({ y0 })}
          />
          {isMotion && (
            <NumberSlider
              key={`${equation.rhs_expression}:v0`}
              spec={{ name: "v0", default: 0, min: -10, max: 10, step: 0.1 }}
              meaning="velocidade inicial"
              value={snapshot.v0}
              onChange={(v0) => update({ v0 })}
            />
          )}
          <NumberSlider
            key={`${equation.rhs_expression}:dt`}
            spec={{ name: "dt", default: 0.5, min: 0.01, max: 5, step: 0.01 }}
            meaning="passo do cálculo"
            value={snapshot.dt}
            onChange={(dt) => update({ dt })}
          />
        </>
      )}
      <NumberSlider
        key={`${equation.rhs_expression}:t_max`}
        spec={{ name: "t_max", default: 20, min: 1, max: 200, step: 1 }}
        meaning="tempo final"
        value={snapshot.tMax}
        onChange={(tMax) => update({ tMax })}
      />
    </div>
  );
}
