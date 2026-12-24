import { useCallback, useDeferredValue, useMemo } from "react";

import { checkableHint, evaluateAttempt } from "../lab/attempt";
import { regionOf } from "../lab/simulation";
import type { Laboratory } from "../lab/useLaboratory";
import { unsupported, type Verdict, verdict } from "../lab/verdict";
import { type ReadStep, type StepCheck, useStepCheck } from "./useStepCheck";

/** Confere os passos contra a equação do Estúdio, com os valores dos controles. */
export function useAttempt({ equation, result, snapshot }: Laboratory): StepCheck {
  const { values, y0, v0, tMax } = snapshot;
  const now = useMemo(
    () => ({ equation, result, inputs: { values, y0, v0, tMax } }),
    [equation, result, values, y0, v0, tMax],
  );
  // Reavaliar todos os passos leva alguns milissegundos: o controle se move antes.
  const settled = useDeferredValue(now);

  const judge = useCallback(
    ({ parsed, failure }: ReadStep): Verdict => {
      const { equation, result, inputs } = settled;
      if (!equation || !result?.ok || result.data.kind === "explicit") {
        return verdict(
          "unsupported",
          "Falta a equação diferencial",
          "No campo Equação, escreva o que você está resolvendo, com a derivada, como dP/dt.",
        );
      }
      return parsed
        ? evaluateAttempt(equation, parsed, inputs, ...regionOf(result.data))
        : unsupported([failure, checkableHint(equation)].filter(Boolean).join(" "));
    },
    [settled],
  );
  const isDifferential = equation !== null && equation.equation_type !== "EXPLICIT_FN";
  return useStepCheck(isDifferential ? equation : null, judge);
}
