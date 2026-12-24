import { useMemo } from "react";

import type { Trajectory } from "../engine/integrators";
import { Tabs } from "../ui/Tabs";
import { Diagnostics, diagnosticRows } from "./Diagnostics";
import { withAttempt } from "./figure";
import { Plot } from "./Plot";
import type { Curve, View } from "./snapshot";
import type { Laboratory } from "./useLaboratory";

const CURVES: readonly { id: Curve; label: string; line: string }[] = [
  { id: "analytic", label: "Analítica", line: "border-dashed border-curve-analytic" },
  { id: "rk4", label: "RK4", line: "border-curve-rk4" },
  { id: "euler", label: "Euler", line: "border-curve-euler" },
];

/** Em um sistema, a cor é da função, e o traço, do método. */
const METHODS: typeof CURVES = [
  { id: "rk4", label: "RK4", line: "border-muted" },
  { id: "euler", label: "Euler", line: "border-dotted border-muted" },
];

function viewMessage(lab: Laboratory): string | null {
  const { equation, result, snapshot, status } = lab;
  if (!equation || !result) {
    if (status === "empty") return "Escreva uma equação para ver o gráfico.";
    return status === "loading" ? "Lendo equação…" : "Corrija a equação para ver o gráfico.";
  }
  if (!result.ok) return result.error;
  if (snapshot.view === "evolution") return null;
  if (result.data.kind === "explicit") return "Esta vista só se aplica a equações diferenciais.";
  if (result.data.kind === "ode" && snapshot.view === "phase" && !result.data.phase) {
    return `A linha de fase exige uma EDO autônoma, e esta depende de ${equation.independent_var}.`;
  }
  return null;
}

interface Props {
  lab: Laboratory;
  /** Solução escrita pela pessoa, desenhada junto na vista de evolução. */
  attempt?: Trajectory | null;
  /** Por que a solução exata e o diagnóstico ainda não aparecem. */
  withheld?: string | null;
}

export function GraphPanel({ lab, attempt = null, withheld = null }: Props) {
  const { equation, result, snapshot, update } = lab;
  const showsAttempt = attempt !== null && snapshot.view === "evolution";
  const figure = useMemo(
    () => (lab.figure && attempt && showsAttempt ? withAttempt(lab.figure, attempt) : lab.figure),
    [lab.figure, attempt, showsAttempt],
  );
  const y = equation?.dependent_var ?? "P";
  const t = equation?.independent_var ?? "t";
  const second = equation?.second?.dependent_var;
  /** Com duas grandezas, a posição e a velocidade ou as duas funções, há um plano de fase. */
  const hasPlane = equation?.equation_type === "ODE_2ND" || second !== undefined;
  const views: { id: View; label: string }[] = [
    { id: "evolution", label: `Evolução ${y}(${t})${second ? ` e ${second}(${t})` : ""}` },
    ...(hasPlane
      ? [{ id: "phase" as const, label: "Plano de Fase" }]
      : [
          { id: "phase" as const, label: "Linha de Fase" },
          { id: "field" as const, label: "Campo de Direções" },
        ]),
  ];
  // Um gráfico salvo de outra equação pode trazer uma vista que aqui não existe.
  const view = hasPlane && snapshot.view === "field" ? "phase" : snapshot.view;
  const message = viewMessage(lab);
  const sim = result?.ok ? result.data : null;
  const curves = (sim?.kind === "system" ? METHODS : CURVES).filter(
    ({ id }) => !withheld || id !== "analytic",
  );
  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex flex-wrap items-center justify-between border-b border-border px-2">
        <Tabs
          label="Vista do gráfico"
          options={views}
          value={view}
          onChange={(next) => update({ view: next })}
        />
        {snapshot.view === "evolution" && sim && sim.kind !== "explicit" && (
          <fieldset className="flex flex-wrap gap-x-3 px-2 text-sm">
            <legend className="sr-only">Curvas visíveis</legend>
            {curves.map(({ id, label, line }) => {
              const unavailable = id === "analytic" && sim.kind !== "system" && !sim.analytic;
              return (
                <label
                  key={id}
                  title={unavailable ? "Sem solução exata conhecida para estes valores" : undefined}
                  className={`flex items-center gap-1.5 ${unavailable ? "text-muted" : ""}`}
                >
                  <input
                    type="checkbox"
                    className="accent-accent"
                    disabled={unavailable}
                    checked={!unavailable && snapshot.curves[id]}
                    onChange={(event) =>
                      update({ curves: { ...snapshot.curves, [id]: event.target.checked } })
                    }
                  />
                  <span aria-hidden="true" className={`w-5 border-t-[3px] ${line}`} />
                  {label}
                </label>
              );
            })}
            {showsAttempt && (
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="w-5 border-t-[6px] border-curve-attempt" />
                Sua solução
              </span>
            )}
          </fieldset>
        )}
      </div>
      <div className="min-h-80 flex-1">
        {message || !figure ? (
          <p className="p-4 text-sm text-muted">{message}</p>
        ) : (
          <Plot
            figure={figure}
            legend={snapshot.view === "field" || sim?.kind === "system"}
            label={views.find(({ id }) => id === view)?.label ?? "Gráfico"}
          />
        )}
      </div>
      {withheld ? (
        <p className="border-t border-border px-4 py-2 text-sm text-muted">{withheld}</p>
      ) : (
        equation && sim && <Diagnostics rows={diagnosticRows(equation, sim)} />
      )}
    </div>
  );
}
