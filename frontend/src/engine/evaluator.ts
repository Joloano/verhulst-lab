/**
 * Avaliador seguro das expressões emitidas por `backend/app/services/math_parser.py`.
 * A expressão é compilada uma vez em closures; nenhum texto vira código JavaScript.
 */

export class ExpressionError extends Error {
  override name = "ExpressionError";
}

/** Lado direito com os parâmetros já fixados. */
export type RhsFunction = (independent: number, dependent: number, rate?: number) => number;

export interface CompiledExpression {
  /** Símbolos livres, sem as variáveis, em ordem de aparição. */
  readonly parameters: readonly string[];
  bind(values: Readonly<Record<string, number>>): RhsFunction;
}

type Evaluate = (slots: Float64Array) => number;

const FUNCTIONS = new Map<string, (x: number) => number>([
  ["sin", Math.sin],
  ["cos", Math.cos],
  ["tan", Math.tan],
  ["exp", Math.exp],
  ["ln", Math.log],
  ["log", Math.log10],
  ["sqrt", Math.sqrt],
  ["abs", Math.abs],
  // Degrau unitário: uma força que liga em um instante.
  ["step", (x) => (x < 0 ? 0 : 1)],
]);
const CONSTANTS = new Map([
  ["pi", Math.PI],
  ["e", Math.E],
]);

const MAX_LENGTH = 4000;
const MAX_DEPTH = 100;
const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z]\w*)|([-+*/^()]))/y;

type Token =
  | { kind: "num"; value: number }
  | { kind: "name"; value: string }
  | { kind: "op"; value: string };

function tokenize(source: string): Token[] {
  const text = source.trimEnd();
  const tokens: Token[] = [];
  let position = 0;
  while (position < text.length) {
    TOKEN.lastIndex = position;
    const match = TOKEN.exec(text);
    if (!match) throw new ExpressionError(`Caractere inesperado na posição ${position}`);
    position = TOKEN.lastIndex;
    if (match[1] !== undefined) tokens.push({ kind: "num", value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ kind: "name", value: match[2] });
    else tokens.push({ kind: "op", value: match[3] ?? "" });
  }
  return tokens;
}

export function compileExpression(
  source: string,
  independent: string,
  dependent: string,
  /** Nome da primeira derivada, nas equações de segunda ordem. */
  rate?: string,
): CompiledExpression {
  if (source.length > MAX_LENGTH) throw new ExpressionError("Expressão longa demais");
  const tokens = tokenize(source);
  const slots = new Map([
    [independent, 0],
    [dependent, 1],
    ...(rate ? ([[rate, 2]] as const) : []),
  ]);
  const variables = slots.size;
  let position = 0;
  let depth = 0;

  function accept(operator: string): boolean {
    const token = tokens[position];
    if (token?.kind !== "op" || token.value !== operator) return false;
    position += 1;
    return true;
  }

  function sum(): Evaluate {
    depth += 1;
    if (depth > MAX_DEPTH) throw new ExpressionError("Aninhamento profundo demais");
    let left = product();
    for (;;) {
      const a = left;
      if (accept("+")) {
        const b = product();
        left = (s) => a(s) + b(s);
      } else if (accept("-")) {
        const b = product();
        left = (s) => a(s) - b(s);
      } else {
        depth -= 1;
        return left;
      }
    }
  }

  function product(): Evaluate {
    let left = unary();
    for (;;) {
      const a = left;
      if (accept("*")) {
        const b = unary();
        left = (s) => a(s) * b(s);
      } else if (accept("/")) {
        const b = unary();
        left = (s) => a(s) / b(s);
      } else return left;
    }
  }

  function unary(): Evaluate {
    let negative = false;
    for (;;) {
      if (accept("-")) negative = !negative;
      else if (!accept("+")) break;
    }
    const value = power();
    return negative ? (s) => -value(s) : value;
  }

  // `^` associa à direita e tem precedência sobre o sinal: -x^2 = -(x^2).
  function power(): Evaluate {
    const base = atom();
    if (!accept("^")) return base;
    depth += 1;
    if (depth > MAX_DEPTH) throw new ExpressionError("Aninhamento profundo demais");
    const exponent = unary();
    depth -= 1;
    return (s) => base(s) ** exponent(s);
  }

  function group(): Evaluate {
    const inner = sum();
    if (!accept(")")) throw new ExpressionError("Parêntese não fechado");
    return inner;
  }

  function atom(): Evaluate {
    const token = tokens[position];
    if (!token) throw new ExpressionError("Expressão incompleta");
    position += 1;
    if (token.kind === "num") {
      const { value } = token;
      return () => value;
    }
    if (token.kind === "op") {
      if (token.value === "(") return group();
      throw new ExpressionError(`Operador inesperado: ${token.value}`);
    }
    if (accept("(")) {
      const fn = FUNCTIONS.get(token.value);
      if (!fn) throw new ExpressionError(`Função não permitida: ${token.value}`);
      const argument = group();
      return (s) => fn(argument(s));
    }
    if (FUNCTIONS.has(token.value)) throw new ExpressionError(`${token.value} exige argumento`);
    const constant = CONSTANTS.get(token.value);
    if (constant !== undefined) return () => constant;
    const slot = slots.get(token.value) ?? slots.size;
    slots.set(token.value, slot);
    return (s) => s[slot] as number;
  }

  const root = sum();
  if (position < tokens.length) throw new ExpressionError("Símbolo inesperado");
  const parameters = [...slots.keys()].slice(variables);

  return {
    parameters,
    bind(values) {
      const memory = new Float64Array(slots.size);
      for (const name of parameters) {
        const value = Object.hasOwn(values, name) ? values[name] : undefined;
        if (value === undefined) throw new ExpressionError(`Parâmetro sem valor: ${name}`);
        memory[slots.get(name) as number] = value;
      }
      return (x, y, v = 0) => {
        memory[0] = x;
        memory[1] = y;
        if (rate) memory[2] = v;
        return root(memory);
      };
    },
  };
}
