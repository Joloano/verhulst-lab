import { lazy, Suspense } from "react";

import { ErrorBoundary, FieldFailure } from "../ui/parts";
import type { VisualEditorProps } from "./VisualEditor";

// O editor só interessa a quem escreve; quem lê não o baixa.
const VisualEditor = lazy(() => import("./VisualEditor"));

export function RichText(props: VisualEditorProps) {
  return (
    <ErrorBoundary fallback={<FieldFailure />}>
      <Suspense
        fallback={
          <div aria-busy="true" className="h-48 rounded border border-control p-3 text-sm text-muted">
            Abrindo o editor…
          </div>
        }
      >
        <VisualEditor {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
