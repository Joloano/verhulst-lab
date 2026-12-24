/**
 * Um sistema é guardado como uma fórmula só, com chave: assim o mural, a biblioteca, o PDF e o
 * leitor de tela já sabem mostrá-lo. Na tela, cada equação tem o próprio campo.
 */
const SYSTEM = /^\s*\\begin\{cases\}([\s\S]*)\\end\{cases\}\s*$/;
/** Quebra de linha, com o espaço opcional do LaTeX: `\\[4pt]`. */
const LINE_BREAK = /\\\\(?:\[[^\]]*\])?/;

export interface EquationPair {
  first: string;
  /** `null` se há uma equação só; vazia enquanto a pessoa ainda não a escreveu. */
  second: string | null;
}

export function splitSystem(latex: string): EquationPair {
  const inside = SYSTEM.exec(latex)?.[1];
  if (inside === undefined) return { first: latex, second: null };
  const [first = "", ...others] = inside.split(LINE_BREAK);
  // Uma terceira linha fica à vista, para o aviso do servidor fazer sentido.
  return { first: first.trim(), second: others.join(String.raw`\\`).trim() };
}

export const joinSystem = ({ first, second }: EquationPair): string =>
  second === null ? first : String.raw`\begin{cases}${first}\\${second}\end{cases}`;

export const isSystem = (latex: string) => SYSTEM.test(latex);

/** Um campo que só tem o lado da derivada, como `dy/dt =`, ainda espera a equação. */
export const isBlank = (equation: string) => /^\s*$|=\s*$/.test(equation);

/** A equação que a pessoa escreveu à mão entra no campo vazio do sistema, se houver um. */
export function placeReading(current: string, reading: string): string {
  const { first, second } = splitSystem(current);
  if (second === null || isSystem(reading)) return reading;
  if (isBlank(second)) return joinSystem({ first, second: reading });
  return isBlank(first) ? joinSystem({ first: reading, second }) : reading;
}
