/** Exporta o caderno em LaTeX, para submissão a eventos e revistas. */
import type { BlockContent, PhrasingContent, RootContent } from "mdast";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

import type { Notebook } from "../api/notebooks";
import { expandDisplayMath } from "../math/displayMath";
import { plainLatex } from "../math/plainLatex";
import { SECTIONS, sortReferences } from "./structure";

const parser = unified().use(remarkParse).use(remarkMath);

const SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}", "{": "\\{", "}": "\\}", $: "\\$", "&": "\\&", "#": "\\#",
  "%": "\\%", _: "\\_", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}",
};
export const escapeLatex = (text: string) =>
  text.replace(/[\\{}$&#%_^~]/g, (char) => SPECIAL[char] ?? char);

function inline(nodes: PhrasingContent[]): string {
  return nodes
    .map((node): string => {
      switch (node.type) {
        case "text":
          return escapeLatex(node.value);
        case "strong":
          return `\\textbf{${inline(node.children)}}`;
        case "emphasis":
          return `\\emph{${inline(node.children)}}`;
        case "inlineMath":
          return `$${plainLatex(node.value)}$`;
        case "inlineCode":
          return `\\texttt{${escapeLatex(node.value)}}`;
        case "break":
          return "\\\\\n";
        case "link":
          return `${inline(node.children)} (\\url{${node.url.replace(/[{}\\]/g, "")}})`;
        default:
          return "children" in node ? inline(node.children) : "";
      }
    })
    .join("");
}

function block(node: RootContent | BlockContent): string {
  switch (node.type) {
    case "paragraph":
      return inline(node.children);
    case "heading":
      return `\\subsection*{${inline(node.children)}}`;
    case "math":
      return `\\[\n${plainLatex(node.value)}\n\\]`;
    case "blockquote":
      return `\\begin{quote}\n${node.children.map(block).join("\n\n")}\n\\end{quote}`;
    case "list": {
      const kind = node.ordered ? "enumerate" : "itemize";
      const items = node.children.map((item) => `  \\item ${item.children.map(block).join("\n\n")}`);
      return `\\begin{${kind}}\n${items.join("\n")}\n\\end{${kind}}`;
    }
    case "code":
      return `\\texttt{${escapeLatex(node.value)}}`;
    default:
      return "";
  }
}

export const markdownToLatex = (source: string): string =>
  parser.parse(expandDisplayMath(source)).children.map(block).filter(Boolean).join("\n\n");

export const figureName = (index: number) => `figura-${index + 1}.png`;

export function notebookToLatex({ title, author, content }: Notebook): string {
  const { sections, references, figures } = content;
  const body = SECTIONS.filter(({ id }) => id !== "abstract" && id !== "keywords").flatMap(
    ({ id, title: name }) => {
      const text = sections[id]?.trim();
      const parts = text ? [`\\section{${name}}`, markdownToLatex(text)] : [];
      if (id !== "results") return parts;
      const images = figures.map(
        ({ caption }, i) =>
          `\\begin{figure}[htb]\n  \\centering\n  \\includegraphics[width=0.85\\textwidth]{${figureName(i)}}\n` +
          `  \\caption{${escapeLatex(caption)}}\n\\end{figure}`,
      );
      return [...parts, ...images];
    },
  );
  const abstract = sections.abstract?.trim();
  const keywords = sections.keywords?.trim();
  return [
    "\\documentclass[12pt,a4paper]{article}",
    "\\usepackage[utf8]{inputenc}\n\\usepackage[T1]{fontenc}\n\\usepackage[brazil]{babel}",
    "\\usepackage{amsmath,amssymb,graphicx,url}\n\\usepackage[top=3cm,left=3cm,right=2cm,bottom=2cm]{geometry}",
    `\\title{${escapeLatex(title)}}\n\\author{${escapeLatex(author.name)}}\n\\date{}`,
    "\\begin{document}\n\\maketitle",
    abstract && `\\begin{abstract}\n${markdownToLatex(abstract)}\n\\end{abstract}`,
    keywords && `\\noindent\\textbf{Palavras-chave:} ${markdownToLatex(keywords)}`,
    ...body,
    references.length > 0 && "\\section*{Referências}",
    ...sortReferences(references).map((item) => `\\noindent ${markdownToLatex(item)}`),
    "\\end{document}",
  ]
    .filter(Boolean)
    .join("\n\n")
    .concat("\n");
}
