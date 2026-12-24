import { useMemo } from "react";

import { latexToSvg } from "./latex";
import { plainLatex } from "./plainLatex";
import { describeMath } from "./speech";

export function MathView({ latex, display = false }: { latex: string; display?: boolean }) {
  const svg = useMemo(() => latexToSvg(latex, display), [latex, display]);
  const label = useMemo(() => describeMath(latex), [latex]);
  if (!svg) return <code className="num text-muted">{plainLatex(latex)}</code>;
  return (
    <span
      role="img"
      aria-label={label || undefined}
      // As letras passam um pouco da caixa calculada: sem o `visible`, a base delas é cortada.
      className={`[&>svg]:overflow-visible ${display ? "block overflow-x-auto py-2" : "inline-block align-middle"}`}
      // Markup gerado pelo MathJax, que escapa o texto e roda sem extensões de HTML.
      // O rótulo está neste elemento; o SVG interno não deve se anunciar de novo.
      dangerouslySetInnerHTML={{ __html: svg.markup.replace('role="img"', 'aria-hidden="true"') }}
    />
  );
}
