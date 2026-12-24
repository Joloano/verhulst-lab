import { Plus, X } from "lucide-react";
import type { ReactNode } from "react";

import { MathField } from "../math/MathField";
import { MathView } from "../math/MathView";
import { Button } from "../ui/Button";
import { forgottenFunction } from "./meanings";
import { isBlank, joinSystem, splitSystem } from "./system";
import type { Laboratory } from "./useLaboratory";

interface EquationEditorProps {
  lab: Laboratory;
  /** Outras ações sobre a equação, na mesma linha. */
  children?: ReactNode;
}

export function EquationEditor({ lab, children }: EquationEditorProps) {
  const { snapshot, status, error, equation, update, retry } = lab;
  const { first, second } = splitSystem(snapshot.latex);
  const isolated = status === "ready" ? equation?.isolated_latex : null;
  const forgotten = status === "ready" && equation ? forgottenFunction(equation) : null;
  const change = (next: { first?: string; second?: string | null }) =>
    update({ latex: joinSystem({ first, second, ...next }) });
  return (
    <div>
      <MathField
        label="Equação"
        value={first}
        onChange={(latex) => change({ first: latex })}
        invalid={status === "error"}
      />
      {second !== null && (
        <div className="mt-2 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <MathField
              label="Segunda equação"
              value={second}
              onChange={(latex) => change({ second: latex })}
              invalid={status === "error"}
              autoFocus={isBlank(second)}
            />
          </div>
          <button
            type="button"
            aria-label="Tirar a segunda equação"
            title="Tirar a segunda equação"
            onClick={() => change({ second: null })}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded text-muted hover:bg-surface-muted hover:text-danger pointer-coarse:size-11"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      <div aria-live="polite" className="mt-1 min-h-6 text-sm">
        {status === "loading" && <span className="text-muted">Lendo equação…</span>}
        {isolated && (
          <>
            <span className="text-muted">
              {second === null
                ? "Com a derivada isolada, é a mesma equação:"
                : "Com as derivadas isoladas, é o mesmo sistema:"}
            </span>
            <MathView latex={isolated} display />
          </>
        )}
        {error && (
          <span className="flex items-center gap-3 text-danger">
            {error}
            {retry && (
              <Button size="sm" onClick={retry}>
                Tentar de novo
              </Button>
            )}
          </span>
        )}
        {forgotten && equation && (
          <div className="border-l-4 border-curve-euler bg-surface-muted px-3 py-2">
            <p>
              {forgotten} foi lida como um número fixo. Se ela também muda com{" "}
              {equation.independent_var}, falta a equação dela.
            </p>
            <Button
              size="sm"
              className="mt-1.5"
              onClick={() =>
                change({ second: `\\frac{d${forgotten}}{d${equation.independent_var}}=` })
              }
            >
              <Plus size={14} aria-hidden="true" />
              Escrever a equação de {forgotten}
            </Button>
          </div>
        )}
      </div>
      <div className="mb-2 mt-1 flex flex-wrap gap-2 empty:hidden">
        {second === null && !forgotten && (
          <Button size="sm" onClick={() => change({ second: "" })}>
            <Plus size={14} aria-hidden="true" />
            Segunda equação
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}
