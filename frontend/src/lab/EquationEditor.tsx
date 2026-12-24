import { MathField } from "../math/MathField";
import { MathView } from "../math/MathView";
import { Button } from "../ui/Button";
import type { Laboratory } from "./useLaboratory";

export function EquationEditor({ lab }: { lab: Laboratory }) {
  const { snapshot, status, error, equation, update, retry } = lab;
  const isolated = status === "ready" ? equation?.isolated_latex : null;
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
        {isolated && (
          <>
            <span className="text-muted">Com a derivada isolada, é a mesma equação:</span>
            <MathView latex={isolated} display />
          </>
        )}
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
