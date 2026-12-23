import { plainLatex } from "../math/plainLatex";

/** Passos da resolução como blocos. São guardados em Markdown, com as contas entre `$$`. */
export interface Step {
  id: number;
  kind: "math" | "text";
  value: string;
}

let nextId = 0;
export const newStep = (kind: Step["kind"], value = ""): Step => ({ id: nextId++, kind, value });

export function parseSteps(source: string): Step[] {
  return source
    .split(/\$\$([\s\S]*?)\$\$/)
    .map((part, i) => newStep(i % 2 === 1 ? "math" : "text", part.trim()))
    .filter((step) => step.value !== "");
}

/** Conta como ela é guardada: sem comandos do editor nem lacunas não preenchidas. */
export const cleanLatex = (latex: string) =>
  plainLatex(latex)
    .replace(/\\placeholder(?:\[[^\]]*\])?\{[^{}]*\}/g, "{}")
    .replaceAll("$", "")
    .trim();

export const serializeSteps = (steps: readonly Step[]): string =>
  steps
    .map(({ kind, value }) => {
      const text = kind === "math" ? cleanLatex(value) : value.trim();
      return kind === "math" && text ? `$$${text}$$` : text;
    })
    .filter(Boolean)
    .join("\n\n");
