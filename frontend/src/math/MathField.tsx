import { lazy, Suspense } from "react";

import type { MathFieldProps } from "./MathLiveField";

// O MathLive só serve para digitar: páginas que apenas exibem fórmulas não o baixam.
const MathLiveField = lazy(() => import("./MathLiveField"));

export function MathField(props: MathFieldProps) {
  return (
    <Suspense fallback={<div className="math-field" aria-busy="true" />}>
      <MathLiveField {...props} />
    </Suspense>
  );
}
