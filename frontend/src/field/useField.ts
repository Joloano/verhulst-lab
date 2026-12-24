import { useMemo } from "react";

import { parseEquation } from "../api/math";
import { compileExpression, ExpressionError } from "../engine/evaluator";
import {
  coefficients,
  finiteDifferences,
  type Grid,
  MAX_TERMS,
  type Profile,
  seriesSolution,
} from "../engine/pde";
import { useResource } from "../ui/hooks";
import type { FieldSnapshot } from "./snapshot";

export interface FieldResult {
  profile: Profile;
  /** A fórmula escrita para f(x), quando não é uma das formas prontas. */
  formula: string | null;
  /** Amplitude de cada termo da série, do primeiro ao último disponível. */
  coefs: number[];
  series: (x: number, t: number) => number;
  grid: Grid | null;
  gridError: string | null;
}

export function shapeOf(snapshot: FieldSnapshot): Profile | null {
  const { shape, height, length, peak } = snapshot;
  const top = peak * length;
  switch (shape) {
    case "constant":
      return () => height;
    case "half":
      // No degrau, a média dos dois lados: é o valor da série ali, e o que a integral espera.
      return (x) => (height * (1 - Math.sign(x - length / 2))) / 2;
    case "peak":
      return (x) => (x < top ? (height * x) / top : (height * (length - x)) / (length - top));
    case "sine":
      return (x) => height * Math.sin((Math.PI * x) / length);
    case "custom":
      return null;
  }
}

/** Resolve o problema por série e por diferenças finitas, no navegador. */
export function useField(snapshot: FieldSnapshot): {
  result: FieldResult | null;
  error: string | null;
} {
  const { model, ends, shape, height, peak, length, speed, tMax, terms, ratio, latex } = snapshot;
  const custom = useResource(shape === "custom" && latex.trim() ? `field:${latex}` : null, () =>
    parseEquation(latex),
  );
  const parsed = custom.data;

  const profile = useMemo((): Profile | string => {
    const ready = shapeOf({ ...snapshot });
    if (ready) return ready;
    if (!parsed) return "";
    if (parsed.equation_type !== "EXPLICIT_FN" || !parsed.rhs_expression) {
      return "Escreva uma função de x, como f(x) = x(L − x).";
    }
    try {
      const f = compileExpression(parsed.rhs_expression, "x", "f").bind({ L: length });
      return (x) => f(x, 0);
    } catch (error) {
      return error instanceof ExpressionError
        ? `${error.message}. Use só x e L na fórmula.`
        : "Fórmula inválida.";
    }
    // eslint-disable-next-line
  }, [shape, height, peak, length, parsed]);

  const coefs = useMemo(
    () => (typeof profile === "function" ? coefficients(profile, length, ends, MAX_TERMS) : null),
    [profile, length, ends],
  );
  const numeric = useMemo((): { grid: Grid | null; gridError: string | null } => {
    if (typeof profile !== "function") return { grid: null, gridError: null };
    try {
      const medium = { model, ends, length, speed };
      return { grid: finiteDifferences(profile, medium, ratio, tMax), gridError: null };
    } catch (error) {
      if (error instanceof RangeError) return { grid: null, gridError: error.message };
      throw error;
    }
  }, [profile, model, ends, length, speed, ratio, tMax]);

  if (typeof profile !== "function" || !coefs) {
    return { result: null, error: (typeof profile === "string" && profile) || custom.error };
  }
  if (!coefs.every(Number.isFinite)) {
    return { result: null, error: "f(x) precisa ter valor em toda a extensão, de 0 a L." };
  }
  const series = seriesSolution(coefs.slice(0, terms), { model, ends, length, speed });
  const formula = shape === "custom" ? (parsed?.rhs_expression ?? null) : null;
  return { result: { profile, formula, coefs, series, ...numeric }, error: null };
}
