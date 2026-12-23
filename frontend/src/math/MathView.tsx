import { useMemo } from "react";

import { latexToSvg } from "./latex";

export function MathView({ latex, display = false }: { latex: string; display?: boolean }) {
  const svg = useMemo(() => latexToSvg(latex, display), [latex, display]);
  if (!svg) return <code className="num text-muted">{latex}</code>;
  return (
    <span
      role="img"
      aria-label={latex}
      className={display ? "block overflow-x-auto py-2" : "inline-block align-middle"}
      // Markup gerado pelo MathJax, que escapa o texto e roda sem extensões de HTML.
      // O rótulo está neste elemento; o SVG interno não deve se anunciar de novo.
      dangerouslySetInnerHTML={{ __html: svg.markup.replace('role="img"', 'aria-hidden="true"') }}
    />
  );
}
