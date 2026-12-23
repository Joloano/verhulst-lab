import ReactMarkdown, { type Components } from "react-markdown";
import remarkMath from "remark-math";

import { expandDisplayMath } from "./displayMath";
import { MathView } from "./MathView";

const components: Components = {
  code({ className, children }) {
    const text = String(children).replace(/\n$/, "");
    if (className?.includes("math-inline")) return <MathView latex={text} />;
    if (className?.includes("math-display")) return <MathView latex={text} display />;
    return <code className="num">{children}</code>;
  },
  pre: ({ children }) => <div className="overflow-x-auto">{children}</div>,
};

export function Markdown({ source }: { source: string }) {
  return (
    <div className="prose-notes">
      <ReactMarkdown remarkPlugins={[remarkMath]} components={components}>
        {expandDisplayMath(source)}
      </ReactMarkdown>
    </div>
  );
}
