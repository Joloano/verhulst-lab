import { lazy, Suspense } from "react";

import { ErrorBoundary, FieldFailure } from "../ui/parts";
import type { MathFieldProps } from "./MathLiveField";

// O MathLive só serve para digitar: páginas que apenas exibem fórmulas não o baixam.
const MathLiveField = lazy(() => import("./MathLiveField"));

export function MathField(props: MathFieldProps) {
  return (
    <ErrorBoundary fallback={<FieldFailure />}>
      <Suspense fallback={<div className="math-field" aria-busy="true" />}>
        <MathLiveField {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
