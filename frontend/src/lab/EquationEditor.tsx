import { MathField } from "../math/MathField";
import { Button } from "../ui/Button";
import type { Laboratory } from "./useLaboratory";

export function EquationEditor({ lab }: { lab: Laboratory }) {
  const { snapshot, status, error, update, retry } = lab;
  return (
    <div>
      <MathField
        label="Equação"
        value={snapshot.latex}
        onChange={(latex) => update({ latex })}
        invalid={status === "error"}
      />
      <div aria-live="polite" className="mt-1 min-h-6 text-sm">
        {status === "loading" && <span className="text-muted">Lendo equação…</span>}
        {error && (
          <span className="flex items-center gap-3 text-danger">
            {error}
            <Button size="sm" onClick={retry}>
              Tentar de novo
            </Button>
          </span>
        )}
      </div>
    </div>
  );
}
