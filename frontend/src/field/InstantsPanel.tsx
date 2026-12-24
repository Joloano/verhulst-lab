import { Wand2 } from "lucide-react";

import { formatNumber } from "../format";
import type { Figure } from "../lab/figure";
import { Plot } from "../lab/Plot";
import { Button } from "../ui/Button";
import { inputClass } from "../ui/form";
import { type FieldSnapshot, instantsOf } from "./snapshot";

interface Props {
  snapshot: FieldSnapshot;
  figure: Figure;
  onChange: (instants: number[]) => void;
}

/** A figura que vai para a biblioteca, o PNG e o PDF, com os instantes à escolha. */
export function InstantsPanel({ snapshot, figure, onChange }: Props) {
  const instants = instantsOf(snapshot);
  const shown = instants.map(formatNumber).join(", ");
  return (
    <div className="space-y-3 p-3">
      <p className="text-sm text-muted">
        É esta a figura do gráfico salvo, do PNG e do PDF. Escolha os instantes que contam a sua
        história.
      </p>
      <div className="h-[24rem]">
        <Plot figure={figure} label={`Solução no início e em t = ${shown}`} />
      </div>
      <fieldset className="flex flex-wrap items-end gap-3 text-sm">
        <legend className="mb-1 font-medium">Instantes, além do início</legend>
        {instants.map((instant, i) => (
          <label key={`${i}:${instant}`} className="w-28">
            <span className="text-muted">Instante {i + 1}</span>
            <input
              type="number"
              step="any"
              min={0}
              defaultValue={instant}
              onBlur={(event) => {
                const next = event.target.valueAsNumber;
                if (next === instant) return;
                if (next > 0) onChange(instants.map((other, j) => (j === i ? next : other)));
                else event.target.value = String(instant);
              }}
              onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
              className={`num ${inputClass}`}
            />
          </label>
        ))}
        {snapshot.instants.length > 0 && (
          <Button onClick={() => onChange([])}>
            <Wand2 size={16} aria-hidden="true" />
            Voltar aos sugeridos
          </Button>
        )}
      </fieldset>
    </div>
  );
}
