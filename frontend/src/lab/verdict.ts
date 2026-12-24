import type { Trajectory } from "../engine/integrators";

/** Resultado da conferência de um passo. */
export interface Verdict {
  status: "correct" | "partial" | "wrong" | "unsupported";
  title: string;
  detail: string;
  /** Curva da solução escrita, para comparar no gráfico. */
  curve: Trajectory | null;
  /** Em um sistema, se a conta descreve a solução: raramente há fórmula para cada função. */
  isOrbit?: boolean;
}

/** Diferença relativa que nem se comenta. */
export const EXACT = 1e-3;
/** Até aqui, a diferença se explica por constantes arredondadas à mão. */
export const ROUNDED = 1e-2;

export const verdict = (status: Verdict["status"], title: string, detail: string): Verdict => ({
  status,
  title,
  detail,
  curve: null,
});

export const unsupported = (detail: string) =>
  verdict("unsupported", "Este passo não dá para conferir", detail);

/** Resposta para uma cadeia, como `a = b = c`: a primeira igualdade com problema, se houver. */
export function inChain(verdicts: readonly Verdict[]): Verdict {
  const [first, ...others] = verdicts;
  if (!first) return unsupported("Falta o sinal de igual.");
  if (others.length === 0) return first;
  const curve = verdicts.find((found) => found.curve)?.curve ?? null;
  for (const status of ["wrong", "unsupported", "partial"] as const) {
    const index = verdicts.findIndex((found) => found.status === status);
    const found = verdicts[index];
    if (found) return { ...found, title: `${found.title} na ${index + 1}ª igualdade`, curve };
  }
  return (
    verdicts.find((found) => found.curve) ?? {
      ...(verdicts.find((found) => found.isOrbit) ?? first),
      title: "As igualdades conferem",
      detail: verdicts.at(-1)?.detail ?? "",
    }
  );
}
