import { useCallback, useMemo, useRef, useState } from "react";

import { ApiError } from "../api/client";
import { parseEquation, type ParsedEquation } from "../api/math";
import { checkableHint, evaluateAttempt, type Verdict } from "../lab/attempt";
import type { Laboratory } from "../lab/useLaboratory";
import { cleanLatex } from "./steps";

interface Attempt {
  stepId: number;
  parsed: ParsedEquation | null;
  /** Por que o servidor não entendeu o passo. */
  failure: string | null;
}

export interface AttemptCheck {
  stepId: number | null;
  pending: boolean;
  verdict: Verdict | null;
  check: (stepId: number, latex: string) => void;
  clear: () => void;
}

/** Parece solução ou equação diferencial, então um erro de escrita merece ser explicado. */
const LOOKS_CHECKABLE =
  /\\frac\s*\{\s*d|\\d{1,2}ot|[A-Za-z]\s*'|^\s*\{?\s*[A-Za-z]\s*(?:=|\(|\\left\()/;

/** Conferência de um passo. Lido uma vez, é reavaliado aqui quando os controles mudam. */
export function useAttempt(lab: Laboratory): AttemptCheck {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const latest = useRef(0);
  const { equation, result, snapshot } = lab;
  const { y0, v0, tMax } = snapshot;
  const values = JSON.stringify(snapshot.values);

  const verdict = useMemo((): Verdict | null => {
    if (!attempt) return null;
    if (!equation || !result?.ok || result.data.kind === "explicit") {
      return {
        status: "unsupported",
        title: "Falta a equação diferencial",
        detail: "No campo Equação, escreva o que você está resolvendo, com a derivada, como dP/dt.",
        curve: null,
      };
    }
    if (!attempt.parsed) {
      return {
        status: "unsupported",
        title: "Este passo não dá para conferir",
        detail: [attempt.failure, checkableHint(equation)].filter(Boolean).join(" "),
        curve: null,
      };
    }
    const inputs = { values: JSON.parse(values) as Record<string, number>, y0, v0, tMax };
    return evaluateAttempt(equation, attempt.parsed, inputs, result.data.bounds);
  }, [attempt, equation, result, values, y0, v0, tMax]);

  const clear = useCallback(() => {
    latest.current += 1;
    setAttempt(null);
    setPendingId(null);
  }, []);

  const check = useCallback((stepId: number, latex: string) => {
    const turn = (latest.current += 1);
    setAttempt(null);
    setPendingId(stepId);
    const settle = (next: Omit<Attempt, "stepId">) => {
      if (latest.current !== turn) return;
      setPendingId(null);
      setAttempt({ stepId, ...next });
    };
    const clean = cleanLatex(latex);
    parseEquation(clean).then(
      (parsed) => settle({ parsed, failure: null }),
      (error: unknown) => {
        const message = error instanceof ApiError ? error.message : "Falha ao ler o passo.";
        const isSyntax = error instanceof ApiError && error.status === 422;
        settle({
          parsed: null,
          failure: isSyntax && !LOOKS_CHECKABLE.test(clean) ? null : message,
        });
      },
    );
  }, []);

  return {
    stepId: attempt?.stepId ?? pendingId,
    pending: pendingId !== null,
    verdict,
    check,
    clear,
  };
}
