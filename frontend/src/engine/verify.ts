/** Confere se uma função satisfaz `y' = f(t, y)`, derivando-a numericamente. */
import type { RhsFunction } from "./evaluator";

export interface EquationCheck {
  ok: boolean;
  /** Instante em que a taxa da curva difere da pedida, para mostrar o erro. */
  mismatch: { t: number; y: number; slope: number; expected: number } | null;
  /** Primeiro instante em que a função não tem valor. */
  undefinedAt: number | null;
}

const SAMPLES = 100;
const RELATIVE = 1e-4;
/** Fração dos pontos que precisa concordar; perto de um polo a derivada numérica falha. */
const AGREEMENT = 0.95;

/** Metade uniforme e metade concentrada no início, onde soluções rápidas se decidem. */
function instants(tMax: number, h: number): number[] {
  const first = 2 * h;
  const span = tMax - 2 * first;
  const spread = Array.from({ length: SAMPLES }, (_, i) => first + (span * i) / (SAMPLES - 1));
  const early = spread.map((_, i) => first + span * 10 ** (-4 * (1 - i / (SAMPLES - 1))));
  return [...spread, ...early].sort((a, b) => a - b);
}

export function satisfiesEquation(
  y: (t: number) => number,
  f: RhsFunction,
  tMax: number,
): EquationCheck {
  const h = Math.min(1e-3, tMax * 1e-4);
  const failures: NonNullable<EquationCheck["mismatch"]>[] = [];
  let compared = 0;
  let undefinedAt: number | null = null;
  for (const t of instants(tMax, h)) {
    const value = y(t);
    if (!Number.isFinite(value)) {
      undefinedAt = t;
      break;
    }
    const slope = (y(t - 2 * h) - 8 * y(t - h) + 8 * y(t + h) - y(t + 2 * h)) / (12 * h);
    const expected = f(t, value);
    const rate = Math.abs(slope) + Math.abs(expected);
    // Já estacionada: qualquer curva concorda ali, então o ponto não prova nada.
    if (rate <= 1e-6 * Math.max(1, Math.abs(value))) continue;
    compared += 1;
    if (!(Math.abs(slope - expected) <= RELATIVE * rate)) {
      failures.push({ t, y: value, slope, expected });
    }
  }
  const ok = undefinedAt === null && failures.length <= compared * (1 - AGREEMENT);
  return { ok, mismatch: ok ? null : (failures[failures.length >> 1] ?? null), undefinedAt };
}

/** Compara dois lados direitos em uma grade de pontos. */
export function sameRate(
  f: RhsFunction,
  g: RhsFunction,
  { tMin, tMax, yMin, yMax }: { tMin: number; tMax: number; yMin: number; yMax: number },
): boolean {
  const steps = 12;
  let compared = 0;
  for (let i = 0; i <= steps; i += 1) {
    for (let j = 0; j <= steps; j += 1) {
      const t = tMin + ((tMax - tMin) * i) / steps;
      const y = yMin + ((yMax - yMin) * (j + 0.5)) / (steps + 1);
      const [a, b] = [f(t, y), g(t, y)];
      if (!Number.isFinite(a) && !Number.isFinite(b)) continue;
      compared += 1;
      if (!(Math.abs(a - b) <= 1e-6 * (Math.abs(a) + Math.abs(b)) + 1e-9)) return false;
    }
  }
  return compared > 0;
}
