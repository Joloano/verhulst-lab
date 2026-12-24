import { useCallback, useEffect, useMemo, useState } from "react";

import { ApiError, isTemporary } from "../api/client";
import { parseEquation, type ParsedEquation } from "../api/math";
import { buildFigure, type Figure } from "./figure";
import { simulate, type SimulationResult } from "./simulation";
import { changed, type LabSnapshot, startingSnapshot } from "./snapshot";

const PARSE_DEBOUNCE_MS = 300;

interface Parsed {
  latex: string;
  equation: ParsedEquation;
}

interface Failure {
  latex: string;
  message: string;
  canRetry: boolean;
}

export interface Laboratory {
  snapshot: LabSnapshot;
  /** O que veio na abertura ou a pessoa escolheu, sem os valores padrão da equação. */
  chosen: LabSnapshot;
  update: (change: Partial<LabSnapshot>) => void;
  setValue: (name: string, value: number) => void;
  /** Última equação válida; continua visível enquanto a edição atual está incompleta. */
  equation: ParsedEquation | null;
  result: SimulationResult | null;
  figure: Figure | null;
  status: "empty" | "loading" | "ready" | "error";
  error: string | null;
  /** `null` quando o erro está na equação: tentar de novo daria no mesmo. */
  retry: (() => void) | null;
}

export function useLaboratory(
  initial: Partial<LabSnapshot> = {},
  /** Tira do gráfico a solução exata e os equilíbrios, enquanto a pessoa ainda os procura. */
  { hidesAnswers = false } = {},
): Laboratory {
  const [snapshot, setSnapshot] = useState<LabSnapshot>(() => ({
    ...startingSnapshot(initial.latex ?? ""),
    ...initial,
  }));
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latex = snapshot.latex.trim();

  useEffect(() => {
    if (!latex) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      parseEquation(latex, controller.signal).then(
        (equation) => {
          if (controller.signal.aborted) return;
          setParsed({ latex, equation });
          setFailure(null);
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          const message = error instanceof ApiError ? error.message : "Falha ao ler a equação.";
          setFailure({ latex, message, canRetry: isTemporary(error) });
        },
      );
    }, PARSE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [latex, attempt]);

  const equation = parsed?.equation ?? null;
  const values = useMemo(() => {
    const defaults = equation?.detected_parameters.map((p) => [
      p.name,
      snapshot.values[p.name] ?? p.default,
    ]);
    return Object.fromEntries(defaults ?? []) as Record<string, number>;
  }, [equation, snapshot.values]);

  const { y0, v0, dt, tMax, view, curves } = snapshot;
  const result = useMemo(
    () => equation && simulate(equation, { values, y0, v0, dt, tMax }),
    [equation, values, y0, v0, dt, tMax],
  );
  const parsedLatex = parsed?.latex ?? "";
  const figure = useMemo(() => {
    if (!equation || !result?.ok) return null;
    return buildFigure(equation, result.data, {
      view,
      curves: hidesAnswers ? { ...curves, analytic: false } : curves,
      latex: parsedLatex,
      hidesAnswers,
    });
  }, [equation, result, view, curves, parsedLatex, hidesAnswers]);

  const update = useCallback(
    (change: Partial<LabSnapshot>) => setSnapshot((current) => changed(current, change)),
    [],
  );
  const setValue = useCallback(
    (name: string, value: number) =>
      setSnapshot((current) => ({ ...current, values: { ...current.values, [name]: value } })),
    [],
  );
  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  const current = failure?.latex === latex ? failure : null;
  const error = current?.message ?? null;
  const status = !latex ? "empty" : error ? "error" : parsedLatex === latex ? "ready" : "loading";
  return {
    snapshot: { ...snapshot, values },
    chosen: snapshot,
    update,
    setValue,
    equation,
    result,
    figure,
    status,
    error,
    retry: current?.canRetry ? retry : null,
  };
}
