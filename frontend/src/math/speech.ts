/**
 * Uma fórmula em palavras, para quem usa leitor de tela.
 *
 * Quem ouve não vê onde uma fração ou um expoente acaba. Por isso a descrição diz o fim deles, menos
 * quando o que vem depois já deixa claro.
 */
import type { MmlNode } from "mathjax-full/js/core/MmlTree/MmlNode.js";

import { latexToTree } from "./latex";

const GREEK: Readonly<Record<string, string>> = {
  α: "alfa",
  β: "beta",
  γ: "gama",
  δ: "delta",
  ϵ: "épsilon",
  ε: "épsilon",
  ζ: "zeta",
  η: "eta",
  θ: "teta",
  ϑ: "teta",
  ι: "iota",
  κ: "capa",
  λ: "lambda",
  μ: "mi",
  ν: "ni",
  ξ: "csi",
  π: "pi",
  ρ: "rô",
  ϱ: "rô",
  σ: "sigma",
  ς: "sigma",
  τ: "tau",
  υ: "úpsilon",
  φ: "fi",
  ϕ: "fi",
  χ: "qui",
  ψ: "psi",
  ω: "ômega",
  Γ: "gama maiúsculo",
  Δ: "delta",
  Θ: "teta maiúsculo",
  Λ: "lambda maiúsculo",
  Ξ: "csi maiúsculo",
  Π: "pi maiúsculo",
  Σ: "sigma maiúsculo",
  Φ: "fi maiúsculo",
  Ψ: "psi maiúsculo",
  Ω: "ômega maiúsculo",
};

const FUNCTIONS: Readonly<Record<string, string>> = {
  sin: "seno",
  sen: "seno",
  cos: "cosseno",
  tan: "tangente",
  tg: "tangente",
  sec: "secante",
  csc: "cossecante",
  cossec: "cossecante",
  cot: "cotangente",
  cotg: "cotangente",
  arcsin: "arco seno",
  arcsen: "arco seno",
  arccos: "arco cosseno",
  arctan: "arco tangente",
  arctg: "arco tangente",
  sinh: "seno hiperbólico",
  senh: "seno hiperbólico",
  cosh: "cosseno hiperbólico",
  tanh: "tangente hiperbólica",
  tgh: "tangente hiperbólica",
  degrau: "degrau",
  ln: "logaritmo natural",
  log: "logaritmo",
  exp: "exponencial",
  max: "máximo",
  min: "mínimo",
};

const SYMBOLS: Readonly<Record<string, string>> = {
  "+": "mais",
  "−": "menos",
  "-": "menos",
  "±": "mais ou menos",
  "∓": "menos ou mais",
  "⋅": "vezes",
  "×": "vezes",
  "∗": "vezes",
  "*": "vezes",
  "÷": "dividido por",
  "/": "sobre",
  "=": "igual a",
  "≠": "diferente de",
  "≈": "aproximadamente igual a",
  "≃": "aproximadamente igual a",
  "≡": "equivalente a",
  "∼": "semelhante a",
  "∝": "proporcional a",
  "<": "menor que",
  ">": "maior que",
  "≤": "menor ou igual a",
  "≥": "maior ou igual a",
  "≪": "muito menor que",
  "≫": "muito maior que",
  "→": "tende a",
  "↦": "leva a",
  "⇒": "implica",
  "⟹": "implica",
  "⇔": "equivale a",
  "⟺": "equivale a",
  "∴": "portanto",
  "∈": "pertence a",
  "∉": "não pertence a",
  "∀": "para todo",
  "∃": "existe",
  "∞": "infinito",
  "∂": "d parcial",
  "∇": "nabla",
  "!": "fatorial",
  "%": "por cento",
  "…": "reticências",
  "⋯": "reticências",
  "∘": "graus",
  "°": "graus",
  "′": "linha",
  "″": "duas linhas",
  "‴": "três linhas",
  "(": "abre parênteses",
  ")": "fecha parênteses",
  "[": "abre colchetes",
  "]": "fecha colchetes",
  "{": "abre chaves",
  "}": "fecha chaves",
};

const ACCENTS: Readonly<Record<string, string>> = {
  "˙": "ponto",
  "¨": "dois pontos",
  "¯": "barra",
  "―": "barra",
  "^": "chapéu",
  ˆ: "chapéu",
  "~": "til",
  "˜": "til",
};
const BIG: Readonly<Record<string, string>> = { "∫": "integral", "∑": "soma", "∏": "produto" };
const PRIMES: Readonly<Record<string, number>> = { "′": 1, "″": 2, "‴": 3 };
/** Em uma conta que ainda está sendo escrita. */
const EMPTY = "espaço vazio";

const [SUMS, RELATIONS, SEPARATORS, OPENERS, CLOSERS, BAR] = [
  "++−-±",
  "=≠≈≃≡∼∝<>≤≥≪≫→↦⇒⟹⇔⟺∴∈∉",
  ",;",
  "([{",
  ")]}",
  "|",
].map((marks) => new Set(marks)) as [
  Set<string>,
  Set<string>,
  Set<string>,
  Set<string>,
  Set<string>,
  Set<string>,
];

// ------------------------------------------------------------------------------- o que se lê

/** Um pedaço da fórmula: só o que a fala precisa da árvore do MathJax. */
interface Piece {
  /** O nome no MathML, como `mi`, `mfrac` ou `msup`. */
  kind: string;
  text: string;
  /** Numerador e denominador, base e expoente, ou as linhas de uma tabela. */
  parts: Piece[][];
}

/** Camadas que só agrupam. */
const GROUPS = new Set(["math", "inferredMrow", "mrow", "TeXAtom", "mstyle", "mpadded", "mtd"]);
const TOKENS = new Set(["mi", "mn", "mo", "mtext"]);
const SCRIPTS = new Set(["msub", "msup", "msubsup", "munder", "mover", "munderover"]);
const APPLY = "\u2061";

function textOf(node: MmlNode): string {
  if (node.kind === "text") return (node as unknown as { getText: () => string }).getText();
  return (node.childNodes as MmlNode[]).map((child) => (child ? textOf(child) : "")).join("");
}

function piecesOf(node: MmlNode | null | undefined): Piece[] {
  if (!node) return [];
  const children = node.childNodes as (MmlNode | null)[];
  if (GROUPS.has(node.kind)) return joinNumbers(children.flatMap(piecesOf));
  const text = textOf(node).trim();
  if (TOKENS.has(node.kind) && (text === "" || text === APPLY)) return [];
  if (node.kind === "mspace" || node.kind === "none") return [];
  const parts = TOKENS.has(node.kind) ? [] : children.map(piecesOf);
  return [{ kind: node.kind, text, parts }];
}

/** O MathJax separa os algarismos de `0{,}0673` e de `4\,900`, que são um número só. */
function joinNumbers(pieces: Piece[]): Piece[] {
  const joined: Piece[] = [];
  pieces.forEach((piece, i) => {
    const last = joined.at(-1);
    const isDecimalComma =
      piece.text === "," &&
      last?.kind === "mn" &&
      pieces[i + 1]?.kind === "mn" &&
      !last.text.includes(",");
    if (last?.kind === "mn" && (piece.kind === "mn" || isDecimalComma)) {
      joined[joined.length - 1] = { ...last, text: last.text + piece.text };
    } else joined.push(piece);
  });
  return joined;
}

/** Sem os índices e expoentes: em `(a + b)^2`, o expoente fica preso ao `)`. */
const core = (piece: Piece): Piece => {
  const base = SCRIPTS.has(piece.kind) ? piece.parts[0]?.[0] : undefined;
  return base ? core(base) : piece;
};

const isMark = (piece: Piece | undefined, ...marks: Set<string>[]) =>
  piece !== undefined &&
  TOKENS.has(core(piece).kind) &&
  marks.some((set) => set.has(core(piece).text));

const isPrime = (pieces: readonly Piece[]) =>
  pieces.length > 0 && pieces.every(({ text }) => text in PRIMES);

/** Letra, número ou letra com índice ou linha: ninguém se perde ao ouvir. */
function isShort(pieces: readonly Piece[]): boolean {
  const [piece, ...others] = pieces;
  if (!piece || others.length > 0) return false;
  const [base = [], script = []] = piece.parts;
  if (piece.kind === "msub") return isShort(base) && isShort(script);
  if (piece.kind === "msup") return isShort(base) && isPrime(script);
  return TOKENS.has(piece.kind) && piece.kind !== "mo";
}

/** `x^2` se lê "x ao quadrado", e o fim é claro. */
const isSquare = ({ kind, parts: [base = [], power = []] }: Piece) =>
  kind === "msup" && isShort(base) && power.length === 1 && /^[23]$/.test(power[0]?.text ?? "");

/** Só letras, números e quadrados, como `r P` ou `n^2 t`. */
const isProduct = (pieces: readonly Piece[]) =>
  pieces.length > 0 && pieces.every((piece) => isShort([piece]) || isSquare(piece));

/** Sem uma soma que pareça continuar do lado de fora, como em `e^{rt + C}`. */
const isOneTerm = (pieces: readonly Piece[]) =>
  !pieces.some((piece, i) => i > 0 && isMark(piece, SUMS, RELATIONS));

const isFunction = (piece: Piece) => core(piece).kind === "mi" && core(piece).text in FUNCTIONS;

/** Unidades, como °C: ficam junto do número, sem produto. */
const isUnit = ({ kind, text }: Piece) => kind === "mtext" || /^[∘°]/.test(text);

/** Integral, soma, limite ou `d/dt`: o que vem depois é o argumento. */
const isOpening = (piece: Piece) =>
  core(piece).text in BIG || core(piece).text === "lim" || derivativeOf(piece)?.of.length === 0;

interface Derivative {
  /** O que multiplica dentro do numerador, como o L de `L dI/dt` digitado como fração. */
  factor: Piece[];
  order: number;
  isPartial: boolean;
  of: Piece[];
  by: Piece[];
}

/** `dy/dx`, `d²y/dx²` ou `∂u/∂t`; `null` se a fração é uma fração. */
function derivativeOf({ kind, parts: [above = [], below = []] }: Piece): Derivative | null {
  const letter = below[0]?.text;
  if (kind !== "mfrac" || (letter !== "d" && letter !== "∂")) return null;
  const start = above.findIndex((piece) => core(piece).text === letter);
  const first = above[start];
  const factor = above.slice(0, start);
  if (!first || (factor.length > 0 && !isProduct(factor))) return null;
  const order = first.kind === "msup" ? Number(first.parts[1]?.[0]?.text) : 1;
  const by = below.filter(({ text }) => text !== letter).map(core);
  if (by.length === 0 || !(order > 0)) return null;
  return { factor, order, isPartial: letter === "∂", of: above.slice(start + 1), by };
}

/** Se há um produto sem sinal que o ouvido não perceberia, como em `P₀e^{rt}` ou `r(1 - P)`. */
function multiplies(previous: Piece | undefined, piece: Piece, next: Piece | undefined): boolean {
  if (
    !previous ||
    isUnit(previous) ||
    isUnit(piece) ||
    isFunction(previous) ||
    isOpening(previous)
  ) {
    return false;
  }
  // Depois de um sinal ou de um parêntese que abre, não há produto.
  if (core(previous).kind === "mo" && !isMark(previous, CLOSERS)) return false;
  if (isOpening(piece)) return true;
  if (core(piece).kind === "mo") return isMark(piece, OPENERS);
  if (isFunction(piece) || !isProduct([piece])) return true;
  const isDifferential = piece.text === "d" && next !== undefined && isShort([next]);
  return !isDifferential && !isProduct([previous]);
}

// ------------------------------------------------------------------------------- como se lê

interface Group {
  spoken: string;
  /** Onde continua a leitura. */
  next: number;
}

/** `capitals` são as letras que também aparecem minúsculas: só pelo som, não dá para separá-las. */
function speaker(capitals: ReadonlySet<string>) {
  /** `closed` diz se o que vem depois não pode ser confundido com o fim desta parte. */
  function say(pieces: readonly Piece[], closed: boolean): string {
    const words: string[] = [];
    for (let i = 0; i < pieces.length;) {
      const piece = pieces[i] as Piece;
      const next = pieces[i + 1];
      if (multiplies(pieces[i - 1], piece, next)) words.push("vezes");
      const group = modulus(pieces, i) ?? rows(pieces, i) ?? application(pieces, i);
      const isClosed = next ? isMark(next, RELATIONS, SEPARATORS, CLOSERS) : closed;
      words.push(group?.spoken ?? one(piece, isClosed));
      i = group?.next ?? i + 1;
    }
    return words.join(" ").replace(/ ([,;:])/g, "$1");
  }

  /** `|x|` */
  function modulus(pieces: readonly Piece[], start: number): Group | null {
    if (pieces[start]?.text !== "|") return null;
    const end = pieces.findIndex((piece, i) => i > start && isMark(piece, BAR));
    if (end === -1) return null;
    const inside = pieces.slice(start + 1, end);
    const spoken = `módulo de ${say(inside, true)}${isShort(inside) ? "" : ", fim do módulo"}`;
    return { spoken: spoken + tail(pieces[end]), next: end + 1 };
  }

  /** Um sistema de equações ou uma matriz, com o delimitador que os cerca. */
  function rows(pieces: readonly Piece[], start: number): Group | null {
    const [open, table, close] = pieces.slice(start, start + 3);
    if (!isMark(open, OPENERS) || table?.kind !== "mtable") return null;
    const name = open?.text === "{" ? "sistema" : "matriz";
    return { spoken: `${name}, ${lines(table)}`, next: start + (isMark(close, CLOSERS) ? 3 : 2) };
  }

  /** `P(t)` ou `u(x, t)`. Em `r(1 - P)`, o parêntese é um produto. */
  function application(pieces: readonly Piece[], start: number): Group | null {
    const name = pieces[start];
    if (!name || core(name).kind !== "mi" || isFunction(name) || !isShort([name])) return null;
    if (pieces[start + 1]?.text !== "(") return null;
    const end = pieces.findIndex((piece, i) => i > start && isMark(piece, CLOSERS));
    const inside = pieces.slice(start + 2, end);
    const isList =
      end !== -1 &&
      inside.length % 2 === 1 &&
      inside.every((piece, i) => (i % 2 === 1 ? piece.text === "," : isShort([piece])));
    if (!isList) return null;
    const values = inside.filter((_, i) => i % 2 === 0).map((piece) => one(piece, true));
    const spoken = `${one(name, true)} de ${values.join(" e ")}${tail(pieces[end])}`;
    return { spoken, next: end + 1 };
  }

  /** O expoente que fica preso ao sinal de fechar, como em `f(x)^2`. */
  const tail = (close: Piece | undefined) =>
    close?.kind === "msup" ? ` ${power(close.parts[1] ?? [], true)}` : "";

  function one(piece: Piece, closed: boolean): string {
    const [first = [], second = []] = piece.parts;
    if (piece.kind === "mfrac") return fraction(piece, closed);
    if (piece.kind === "msqrt") return root("raiz quadrada", first, closed);
    if (piece.kind === "mroot") {
      const index = say(second, true);
      return root(index === "3" ? "raiz cúbica" : `raiz de índice ${index}`, first, closed);
    }
    if (piece.kind === "mtable") return lines(piece);
    return SCRIPTS.has(piece.kind) ? scripts(piece, closed) : token(piece);
  }

  function token({ kind, text }: Piece): string {
    if (kind === "mtext" || kind === "mn") return text;
    if (text in FUNCTIONS) return `${FUNCTIONS[text]} de`;
    if (text in BIG) return `${BIG[text]} de`;
    if (capitals.has(text)) return `${text} maiúsculo`;
    if (text.startsWith("°")) return `graus ${text.slice(1)}`.trim();
    return GREEK[text] ?? SYMBOLS[text] ?? text;
  }

  function fraction(piece: Piece, closed: boolean): string {
    const derivative = derivativeOf(piece);
    if (derivative) {
      const { factor, order, isPartial, of, by } = derivative;
      const ordinal = ["", "", "segunda ", "terceira "][order];
      const name =
        (factor.length > 0 ? `${say(factor, true)} vezes ` : "") +
        `${ordinal ?? ""}derivada${isPartial ? " parcial" : ""}` +
        (ordinal === undefined ? ` de ordem ${order}` : "");
      const variables = by.map((variable) => one(variable, true)).join(" e ");
      return of.length > 0
        ? `${name} de ${say(of, true)} em relação a ${variables}`
        : `${name} em relação a ${variables} de`;
    }
    const [above = [], below = []] = piece.parts;
    if (isProduct(above) && isShort(below))
      return `${say(above, false)} sobre ${say(below, closed)}`;
    return longFraction(piece);
  }

  const longFraction = ({ parts: [above = [], below = []] }: Piece) =>
    `fração ${say(above, false) || EMPTY} sobre ${say(below, true) || EMPTY}, fim da fração`;

  function root(name: string, inside: readonly Piece[], closed: boolean): string {
    const isClear = isShort(inside) || (closed && isOneTerm(inside));
    return `${name} de ${say(inside, true)}${isClear ? "" : ", fim da raiz"}`;
  }

  function scripts(piece: Piece, closed: boolean): string {
    const [base = [], second = [], third = []] = piece.parts;
    const isRaised = piece.kind === "msup" || piece.kind === "mover";
    const [below, above] = isRaised ? [[], second] : [second, third];
    const symbol = base[0]?.text ?? "";
    if (symbol in BIG) return bounded(symbol, below, above);
    if (symbol === "lim") {
      return `limite, com ${say(below, true).replace(" tende a ", " tendendo a ")}, de`;
    }
    if (piece.kind === "mover") {
      const accent = above[0]?.text ?? "";
      if (accent === "→") return `vetor ${say(base, true)}`;
      if (accent in ACCENTS) return `${say(base, true)} ${ACCENTS[accent]}`;
    }
    const isNamed = base.length === 1 && isFunction(piece);
    const pause = isMark(base[0], CLOSERS) ? "," : "";
    const words = [
      isNamed
        ? FUNCTIONS[symbol]
        : base[0]?.kind === "mfrac" // O expoente é da fração inteira.
          ? longFraction(base[0])
          : say(base, false) + pause,
    ];
    if (below.length > 0) {
      const isClear = isShort(below) || (closed && above.length === 0 && isOneTerm(below));
      words.push(`índice ${say(below, true)}${isClear ? "" : ", fim do índice,"}`);
    }
    if (above.length > 0) words.push(power(above, closed && !isNamed));
    if (isNamed) words.push("de");
    return words.filter(Boolean).join(" ");
  }

  function power(above: readonly Piece[], closed: boolean): string {
    if (isPrime(above)) {
      const count = above.reduce((total, { text }) => total + (PRIMES[text] ?? 0), 0);
      return ["linha", "duas linhas", "três linhas"][count - 1] ?? `${count} linhas`;
    }
    const spoken = say(above, true);
    if (spoken === "2") return "ao quadrado";
    if (spoken === "3") return "ao cubo";
    if (spoken === "graus") return spoken;
    const amount = isMark(above[0], SUMS) ? above.slice(1) : above;
    const isClear = isShort(amount) || (closed && isOneTerm(above));
    return `elevado a ${spoken}${isClear ? "" : ", fim do expoente,"}`;
  }

  /** Integral, soma ou produto com limites. */
  function bounded(symbol: string, below: readonly Piece[], above: readonly Piece[]): string {
    const until = above.length > 0 ? ` até ${say(above, true)}` : "";
    if (below.length === 0) return `${BIG[symbol]}${until && `${until},`} de`;
    const equal = below.findIndex(({ text }) => text === "=");
    const from =
      symbol === "∫"
        ? ` de ${say(below, true)}`
        : equal > 0
          ? `, com ${say(below.slice(0, equal), true)} de ${say(below.slice(equal + 1), true)}`
          : `, com ${say(below, true)}`;
    return `${BIG[symbol]}${from}${until}, de`;
  }

  const lines = (table: Piece) =>
    table.parts
      .map(([row], i) => {
        const cells = row?.parts.filter((cell) => cell.length > 0) ?? [];
        return `linha ${i + 1}: ${cells.map((cell) => say(cell, true)).join(", ")}`;
      })
      .join("; ");

  return say;
}

/** Letras que aparecem nas duas formas, em sua versão maiúscula. */
function capitalsIn(pieces: readonly Piece[]): Set<string> {
  const letters = new Set<string>();
  const collect = (list: readonly Piece[]) =>
    list.forEach(({ kind, text, parts }) => {
      if (kind === "mi" && /^[A-Za-z]$/.test(text)) letters.add(text);
      parts.forEach(collect);
    });
  collect(pieces);
  return new Set([...letters].filter((x) => x !== x.toLowerCase() && letters.has(x.toLowerCase())));
}

/** Descrição em português; `null` quando o MathJax não entende o LaTeX. */
export function describeMath(latex: string): string | null {
  const tree = latexToTree(latex);
  if (!tree) return null;
  const pieces = piecesOf(tree);
  return speaker(capitalsIn(pieces))(pieces, true)
    .replace(/(fim d[ao] \p{L}+)(?= )/gu, "$1,")
    .replace(/,(?=[,;:]|$)/g, "")
    .trim();
}
