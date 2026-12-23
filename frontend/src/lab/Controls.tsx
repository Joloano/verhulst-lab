import type { ParameterSpec } from "../api/math";
import { parameterMeaning } from "./meanings";
import type { Laboratory } from "./useLaboratory";

interface SliderProps {
  spec: ParameterSpec;
  meaning?: string | undefined;
  value: number;
  onChange: (value: number) => void;
}

function NumberSlider({ spec, meaning, value, onChange }: SliderProps) {
  const { name, min, max, step } = spec;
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
          if (Number.isFinite(next)) onChange(next);
          else event.target.value = String(value);
        }}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
        className="num h-7 w-full rounded border border-control bg-surface px-2 text-right text-sm"
      />
    </div>
  );
}

export function Controls({ lab }: { lab: Laboratory }) {
  const { equation, snapshot, update, setValue } = lab;
  if (!equation) return null;
  const isOde = equation.equation_type === "ODE_1ST";
  return (
    <div>
      {equation.detected_parameters.map((spec) => (
        <NumberSlider
          key={spec.name}
          spec={spec}
          meaning={parameterMeaning(equation, spec.name)}
          value={snapshot.values[spec.name] ?? spec.default}
          onChange={(value) => setValue(spec.name, value)}
        />
      ))}
      {isOde && (
        <>
          <NumberSlider
            spec={{ name: `${equation.dependent_var}0`, default: 10, min: 0, max: 200, step: 0.5 }}
            meaning="valor inicial"
            value={snapshot.y0}
            onChange={(y0) => update({ y0 })}
          />
          <NumberSlider
            spec={{ name: "dt", default: 0.5, min: 0.01, max: 5, step: 0.01 }}
            meaning="passo do cálculo"
            value={snapshot.dt}
            onChange={(dt) => update({ dt })}
          />
        </>
      )}
      <NumberSlider
        spec={{ name: "t_max", default: 20, min: 1, max: 200, step: 1 }}
        meaning="tempo final"
        value={snapshot.tMax}
        onChange={(tMax) => update({ tMax })}
      />
    </div>
  );
}
