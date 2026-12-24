/** Contas dos experimentos das aulas: o que a tela mostra e o que conta como resolvido. */
import {
  errorMetrics,
  integrateEuler,
  integrateRk4,
  logisticSolution,
} from "../engine/integrators";
import type { Verdict } from "./check";
import { LAKE, lakeSolution, YEAST } from "./paths/logistic";
import { criticalDamping, motionOf, WHEEL } from "./paths/spring";

// ------------------------------------------------------------------ equação logística

export const FIT_LIMIT = 12;

/** Raiz do erro quadrático médio entre a logística e os dados da levedura. */
export function yeastError(r: number, K: number): number {
  const curve = logisticSolution(r, K, YEAST[0]);
  return Math.sqrt(YEAST.reduce((sum, y, t) => sum + (curve(t) - y) ** 2, 0) / YEAST.length);
}

export const CRITICAL_HARVEST = (LAKE.r * LAKE.K) / 4;

export function harvestTrajectory(h: number) {
  const f = (_t: number, P: number) => LAKE.r * P * (1 - P / LAKE.K) - h;
  const { t, y } = integrateRk4({ f, y0: LAKE.K, dt: 0.05, tMax: 100 });
  // Depois de zerar não há mais o que pescar: a curva para no zero.
  const end = y.findIndex((P) => P <= 0);
  return end === -1
    ? { t, y, collapsed: false }
    : { t: [...t.slice(0, end + 1), 100], y: [...y.slice(0, end), 0, 0], collapsed: true };
}

/** A maior cota segura é 12,5; o controle anda de 0,5 em 0,5. */
export function checkHarvest(h: number): Verdict {
  if (h === CRITICAL_HARVEST) return { correct: true, feedback: "Isso! É o limite exato." };
  return {
    correct: false,
    feedback:
      h > CRITICAL_HARVEST
        ? "Com essa cota o lago acaba. Reduza."
        : "Com essa cota o lago se mantém, mas dá para retirar mais. Continue aumentando.",
  };
}

const lakeRate = (_t: number, P: number) => LAKE.r * P * (1 - P / LAKE.K);
export const eulerTrajectory = (dt: number) =>
  integrateEuler({ f: lakeRate, y0: LAKE.P0, dt, tMax: 60 });

export function eulerError(dt: number): number {
  return errorMetrics(eulerTrajectory(dt), lakeSolution)?.max ?? NaN;
}

export function checkEuler(dt: number): Verdict {
  if (LAKE.r * dt > 2) return { correct: true, feedback: "Isso! Euler não se acomoda mais." };
  return {
    correct: false,
    feedback:
      LAKE.r * dt > 1
        ? "Ele já ultrapassa 100 mil, mas ainda se acomoda. Aumente mais."
        : "Euler ainda acompanha bem a solução exata. Aumente o passo.",
  };
}

// ------------------------------------------------------------------------ decaimento

/** Cem dados. Cada 6 é um átomo que se transformou, e sai do jogo. */
export const DICE = { count: 100, chance: 1 / 6, goal: 20 } as const;

/** Quantos dados restam depois de lançar os que há. */
export const throwDice = (left: number, random: () => number = Math.random) =>
  Array.from({ length: left }, () => random()).filter((value) => value >= DICE.chance).length;

/** Quantos se espera que restem, em média, depois de tantos lançamentos. */
export const expectedDice = (throws: number) => DICE.count * (1 - DICE.chance) ** throws;

/**
 * Média da turma depois de cada lançamento, enquanto ninguém parou. Mais adiante só restaria quem
 * demorou a tirar os 6, e a média seria a dos atrasados.
 */
export function averageThrows(all: readonly (readonly number[])[]): number[] {
  const throws = all.length > 0 ? Math.min(...all.map(({ length }) => length)) : 0;
  return Array.from(
    { length: throws },
    (_, i) => all.reduce((sum, left) => sum + (left[i] ?? 0), 0) / all.length,
  );
}

// --------------------------------------------------------------------- massa e mola

/** O buraco comprime a mola 10 cm; a menos de meio centímetro, a roda está no lugar. */
export const BUMP = { depth: 10, near: 0.5, tMax: 2 } as const;
const BUMP_POINTS = 400;

export function wheelAfterBump(damping: number) {
  const { solution } = motionOf(WHEEL, BUMP.depth, damping);
  const t = Array.from({ length: BUMP_POINTS + 1 }, (_, i) => (i * BUMP.tMax) / BUMP_POINTS);
  const y = t.map(solution);
  const last = y.findLastIndex((position) => Math.abs(position) > BUMP.near);
  const [before = NaN, after = NaN] = y.slice(last, last + 2).map(Math.abs);
  const part = (before - BUMP.near) / (before - after);
  return {
    t,
    y,
    /** Quanto passa do lugar, para o outro lado. */
    overshoot: Math.max(0, -Math.min(...y)),
    /** Quando chega ao lugar para ficar; `null` se o gráfico acaba antes. */
    settled: last < BUMP_POINTS ? ((last + part) * BUMP.tMax) / BUMP_POINTS : null,
  };
}

export function checkDamper(damping: number): Verdict {
  const ideal = criticalDamping(WHEEL);
  if (damping === ideal) {
    return { correct: true, feedback: "Isso! É o menor que não passa do ponto." };
  }
  return {
    correct: false,
    feedback:
      damping < ideal
        ? "A roda ainda passa do ponto. Aumente."
        : "Não passa do ponto, mas dá para chegar antes. Diminua.",
  };
}
