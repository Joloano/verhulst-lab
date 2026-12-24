import { useMemo, useRef, useState } from "react";

import { ApiError } from "../api/client";
import { hasD, type ParsedEquality, parseStep, type StepModel } from "../api/math";
import type { Trajectory } from "../engine/integrators";
import type { Verdict } from "../lab/verdict";
import { cleanLatex, type Step } from "./steps";

/** Um passo como o servidor o entendeu. */
export interface ReadStep {
  parsed: readonly ParsedEquality[] | null;
  /** Por que o servidor não entendeu. */
  failure: string | null;
}

type Written = Pick<Step, "id" | "value">;

export interface StepCheck {
  /** Se já se sabe do que tratam as contas. */
  isReady: boolean;
  verdicts: ReadonlyMap<number, Verdict>;
  /** Passos que o servidor ainda está lendo. */
  pending: ReadonlySet<number>;
  /** O passo conferido sozinho; nulo quando foram todos. */
  focus: number | null;
  /** Curva da última solução escrita, para comparar no gráfico. */
  curve: Trajectory | null;
  check: (steps: readonly Written[]) => void;
  /** Apaga o resultado de um passo, que mudou. */
  forget: (id: number) => void;
  clear: () => void;
}

interface Entry {
  /** Pedido que criou a entrada; a resposta de um pedido antigo é ignorada. */
  turn: number;
  read: ReadStep | null;
}

const NOTHING: ReadonlyMap<number, Entry> = new Map();

async function readStep(latex: string, model: StepModel): Promise<ReadStep> {
  try {
    return { parsed: await parseStep(latex, model), failure: null };
  } catch (error) {
    const isSyntax = error instanceof ApiError && error.status === 422;
    // Sem o sinal de igual não era uma conta para conferir, e o erro de leitura só confundiria.
    if (isSyntax && !latex.includes("=")) return { parsed: null, failure: null };
    return {
      parsed: null,
      failure: error instanceof ApiError ? error.message : "Falha ao ler o passo.",
    };
  }
}

/**
 * Conferência dos passos. Lidos uma vez no servidor, são reavaliados aqui por `judge` quando os
 * controles mudam. `model` diz do que tratam as contas; sem ele, nada é enviado.
 */
export function useStepCheck(
  model: StepModel | null,
  judge: (read: ReadStep) => Verdict,
): StepCheck {
  const subject =
    model &&
    [
      model.equation_type,
      model.dependent_var,
      model.independent_var,
      model.second?.dependent_var,
      hasD(model),
    ].join();
  const [entries, setEntries] = useState(NOTHING);
  const [focus, setFocus] = useState<number | null>(null);
  const [readFor, setReadFor] = useState(subject);
  const lastTurn = useRef(0);
  // Com outra função ou outra variável, o que foi lido já não diz respeito à equação.
  if (readFor !== subject) {
    setReadFor(subject);
    setEntries(NOTHING);
  }

  function check(steps: readonly Written[]) {
    setFocus(steps.length === 1 ? (steps[0]?.id ?? null) : null);
    // O que já foi lido só é reavaliado; o que falhou é lido de novo.
    const unread = steps.filter(({ id }) => !entries.get(id)?.read?.parsed);
    const turn = (lastTurn.current += 1);
    const read = model ? null : { parsed: null, failure: null };
    setEntries(
      (now) => new Map([...now, ...unread.map(({ id }) => [id, { turn, read }] as const)]),
    );
    if (!model) return;
    for (const { id, value } of unread) {
      void readStep(cleanLatex(value), model).then((read) =>
        setEntries((now) =>
          now.get(id)?.turn === turn ? new Map([...now, [id, { turn, read }]]) : now,
        ),
      );
    }
  }

  const forget = (id: number) =>
    setEntries((now) => new Map([...now].filter(([other]) => other !== id)));

  const verdicts = useMemo(
    () =>
      new Map([...entries].flatMap(([id, { read }]) => (read ? [[id, judge(read)] as const] : []))),
    [entries, judge],
  );
  const pending = new Set([...entries].filter(([, { read }]) => !read).map(([id]) => id));
  const curve = [...verdicts.values()].findLast((verdict) => verdict.curve)?.curve ?? null;
  const clear = () => setEntries(NOTHING);
  return { isReady: model !== null, verdicts, pending, focus, curve, check, forget, clear };
}
