/** Exporta o caderno em LaTeX, para submissão a eventos e revistas. */
import type { BlockContent, PhrasingContent, RootContent } from "mdast";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";

import type { Notebook } from "../api/notebooks";
import { expandDisplayMath } from "../math/displayMath";
import { plainLatex } from "../math/plainLatex";
import { type Byline, bylineOf, isNumbered, type Signature } from "./authorship";
import { SECTIONS, sortReferences } from "./structure";

const parser = unified().use(remarkParse).use(remarkMath);

const SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}", "{": "\\{", "}": "\\}", $: "\\$", "&": "\\&", "#": "\\#",
  "%": "\\%", _: "\\_", "^": "\\textasciicircum{}", "~": "\\textasciitilde{}",
};

/** Letras gregas e símbolos soltos no texto: o pdflatex só os aceita como comandos. */
const COMMANDS: Record<string, string> = {
  α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "varepsilon", ϵ: "epsilon", ζ: "zeta",
  η: "eta", θ: "theta", ϑ: "vartheta", ι: "iota", κ: "kappa", λ: "lambda", μ: "mu", ν: "nu",
  ξ: "xi", π: "pi", ρ: "rho", σ: "sigma", ς: "varsigma", τ: "tau", υ: "upsilon", φ: "varphi",
  ϕ: "phi", χ: "chi", ψ: "psi", ω: "omega",
  Γ: "Gamma", Δ: "Delta", Θ: "Theta", Λ: "Lambda", Ξ: "Xi", Π: "Pi", Σ: "Sigma", Υ: "Upsilon",
  Φ: "Phi", Ψ: "Psi", Ω: "Omega",
  "≤": "leq", "≥": "geq", "≠": "neq", "≈": "approx", "≡": "equiv", "∼": "sim", "∝": "propto",
  "∞": "infty", "∂": "partial", "∇": "nabla", "∫": "int", "√": "surd", "∑": "sum", "∏": "prod",
  "⋅": "cdot", "∆": "Delta", "→": "to", "←": "leftarrow", "↔": "leftrightarrow", "↦": "mapsto",
  "⇒": "Rightarrow", "⇐": "Leftarrow", "⇔": "Leftrightarrow", "∈": "in", "∉": "notin",
  "∀": "forall", "∃": "exists", "⊂": "subset", "⊆": "subseteq", "∪": "cup", "∩": "cap",
  "∅": "emptyset", "∴": "therefore", "✓": "checkmark",
  ℝ: "mathbb{R}", ℂ: "mathbb{C}", ℕ: "mathbb{N}", ℤ: "mathbb{Z}", ℚ: "mathbb{Q}",
};
/** Acentos que se somam em uma letra só, como no vietnamita. */
const ACCENTS: Record<string, string> = {
  "\u0300": "\\`", "\u0301": "\\'", "\u0302": "\\^", "\u0303": "\\~", "\u0306": "\\u",
  "\u0323": "\\d",
};

function toLatex(char: string): string {
  if (SPECIAL[char]) return SPECIAL[char];
  if (COMMANDS[char]) return `\\ensuremath{\\${COMMANDS[char]}}`;
  if (char === "−") return "\\ensuremath{-}";
  const plain = () => Array.from(char.normalize("NFKD"), toLatex).join("");
  if (/[\u2070-\u207f]/.test(char)) return `\\textsuperscript{${plain()}}`;
  if (/[\u2080-\u209c]/.test(char)) return `\\textsubscript{${plain()}}`;
  if (/[\u1ea0-\u1ef9]/.test(char)) {
    const [letter = "", ...marks] = char.normalize("NFD");
    // O ponto de baixo vai por último, ou o TeX desloca o acento de cima.
    marks.sort((a, b) => Number(a === "\u0323") - Number(b === "\u0323"));
    return marks.reduce((text, mark) => (ACCENTS[mark] ? `${ACCENTS[mark]}{${text}}` : text), letter);
  }
  return char;
}

export const escapeLatex = (text: string): string =>
  // Letra e acento em um caractere só.
  Array.from(text.normalize("NFC"), toLatex).join("");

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

const mark = (number: number | null) => (number ? `\\textsuperscript{${number}}` : "");
const names = (people: Signature[]) =>
  people.map((person) => escapeLatex(person.name) + mark(person.mark)).join(", ");

/** Conteúdo de `\author`. A caixa deixa uma lista longa de nomes quebrar em mais de uma linha. */
function authorBlock(byline: Byline): string {
  const { authors, advisors, institutions, emails } = byline;
  const numbered = isNumbered(byline);
  const details = [
    ...institutions.map((name, i) => mark(numbered ? i + 1 : null) + escapeLatex(name)),
    emails.map((email) => `\\texttt{${escapeLatex(email)}}`).join(", "),
  ].filter(Boolean);
  const people = [names(authors), advisors.length > 0 && `Orientação: ${names(advisors)}`];
  const lines = people.filter(Boolean).join("\\\\\n");
  if (details.length === 0 && advisors.length === 0) return lines;
  const small = details.length > 0 ? `\\\\[4pt]\n\\small ${details.join("\\\\\n")}` : "";
  return `\\parbox{0.9\\textwidth}{\\centering\n${lines}${small}}`;
}

export function notebookToLatex(notebook: Notebook, byline = bylineOf(notebook)): string {
  const { title, content } = notebook;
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
    "% Cada evento ou revista tem o próprio modelo. Para usá-lo, copie para ele o que está entre\n" +
      "% \\begin{document} e \\end{document} e escreva o título e os autores nos campos de lá.",
    "\\documentclass[12pt,a4paper]{article}",
    "\\usepackage[utf8]{inputenc}\n\\usepackage[T1]{fontenc}\n\\usepackage[brazil]{babel}",
    "\\usepackage{amsmath,amssymb,graphicx,url}\n\\usepackage[top=3cm,left=3cm,right=2cm,bottom=2cm]{geometry}",
    `\\title{${escapeLatex(title)}}\n\\author{${authorBlock(byline)}}\n\\date{}`,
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
