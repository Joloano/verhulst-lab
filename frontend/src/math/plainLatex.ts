/**
 * O editor de contas usa comandos só dele, que o MathJax e os artigos em LaTeX não conhecem.
 * Esta é a única tradução: vale para o que sai do editor e para o que foi salvo antes dela.
 */
const COMMANDS: Readonly<Record<string, string>> = {
  differentialD: "d",
  capitalDifferentialD: "D",
  exponentialE: "e",
  imaginaryI: "i",
  imaginaryJ: "j",
  doubleprime: "\\prime\\prime",
  degree: "^{\\circ}",
  slash: "/",
  coloneq: ":=",
  Colon: "::",
  questeq: "\\stackrel{?}{=}",
  larr: "\\leftarrow",
  lrArr: "\\Leftrightarrow",
  biconditional: "\\leftrightarrow",
  roundimplies: "\\Rightarrow",
  // Comuns em textos brasileiros; no LaTeX, dependem do pacote de idioma.
  sen: "\\operatorname{sen}",
  tg: "\\operatorname{tg}",
};
const OWN_COMMAND = new RegExp(`\\\\(${Object.keys(COMMANDS).join("|")})(?![A-Za-z])( *)`, "g");
const SECOND_PRIME = /\^\s*(?:\{\s*\\doubleprime\s*\}|\\doubleprime(?![A-Za-z]))/g;
const ENDS_IN_COMMAND = /\\[A-Za-z]+$/;

/** LaTeX comum, equivalente ao que o editor de contas devolve. */
export function plainLatex(latex: string): string {
  return latex
    .replace(SECOND_PRIME, "''")
    .replace(OWN_COMMAND, (_, name: string, space: string, offset: number, text: string) => {
      const plain = COMMANDS[name] ?? "";
      // Sem o espaço, `\alpha\differentialD t` viraria o comando `\alphad`.
      const before = ENDS_IN_COMMAND.test(text.slice(0, offset)) ? " " : "";
      return before + plain + (ENDS_IN_COMMAND.test(plain) ? space : "");
    })
    .replace(/\\operatorname(\*?)\{\\mathrm\{([^{}]*)\}\}/g, "\\operatorname$1{$2}");
}
