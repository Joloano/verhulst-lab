import type { ParsedEquation } from "../api/math";
import type { ErrorMetrics } from "../engine/integrators";
import { formatNumber } from "../format";
import { STABILITY } from "./figure";
import type { MotionSimulation, Simulation } from "./simulation";

export interface DiagnosticRow {
  label: string;
  value: string;
}

const describe = (metrics: ErrorMetrics | null) =>
  metrics ? `máx. ${formatNumber(metrics.max)}; RMSE ${formatNumber(metrics.rmse)}` : "sem dados";

/** Sem espalhar o array: trajetórias longas estourariam o limite de argumentos. */
const minMax = (values: number[]): [number, number] =>
  values.reduce<[number, number]>(
    ([low, high], value) => [Math.min(low, value), Math.max(high, value)],
    [Infinity, -Infinity],
  );

const REGIMES = {
  undamped: "sem amortecimento: oscila para sempre",
  under: "subamortecido: oscila e se acalma",
  critical: "amortecimento crítico: volta sem oscilar, o mais rápido possível",
  over: "superamortecido: volta devagar, sem oscilar",
  unstable: "instável: afasta-se do equilíbrio",
} as const;

function motionRows(equation: ParsedEquation, sim: MotionSimulation): DiagnosticRow[] {
  const { dependent_var: y, independent_var: t } = equation;
  const rows: DiagnosticRow[] = [];
  if (sim.linear) {
    const { regime, period, rest } = sim.linear;
    rows.push({ label: "Movimento", value: REGIMES[regime] });
    rows.push({ label: "Equilíbrio", value: `${y} = ${formatNumber(rest)}` });
    if (period !== null) rows.push({ label: "Período", value: `${t} = ${formatNumber(period)}` });
  } else {
    const [low, high] = minMax(sim.rk4.y);
    rows.push({ label: "Alcance", value: `de ${formatNumber(low)} a ${formatNumber(high)}` });
  }
  return rows;
}

export function diagnosticRows(equation: ParsedEquation, sim: Simulation): DiagnosticRow[] {
  if (sim.kind === "explicit") {
    const { y } = sim.curve;
    const rows = [
      { label: "Valor inicial", value: formatNumber(y[0] ?? NaN) },
      { label: "Valor final", value: formatNumber(y.at(-1) ?? NaN) },
    ];
    if (sim.curve.status === "DIVERGED") {
      const t = formatNumber(sim.curve.t.at(-1) ?? 0);
      rows.push({ label: "Domínio", value: `indefinida ou ilimitada após t = ${t}` });
    }
    return rows;
  }

  const { dependent_var: y, independent_var: t } = equation;
  const rows: DiagnosticRow[] = sim.kind === "motion" ? motionRows(equation, sim) : [];
  if (sim.kind === "motion") {
    // As linhas próprias do movimento já estão acima.
  } else if (sim.phase) {
    const equilibria = sim.phase.equilibria.map(
      (e) => `${y} = ${formatNumber(e.y)} (${STABILITY[e.stability].label})`,
    );
    rows.push({ label: "Equilíbrios", value: equilibria.join("; ") || "nenhum no intervalo" });
    const [low, high] = minMax(sim.rk4.y);
    const inflections = sim.phase.inflections.map((p) => {
      // f'(y) = 0 só é inflexão desta solução se a trajetória passar por y.
      const reached = low < p.y && p.y < high;
      const point = `${y} = ${formatNumber(p.y)}, d${y}/d${t} = ${formatNumber(p.rate)}`;
      return reached ? point : `${point} (não atingida por esta solução)`;
    });
    rows.push({ label: "Inflexão", value: inflections.join("; ") || "nenhuma no intervalo" });
  } else {
    const constants = sim.constants.map((value) => `${y} = ${formatNumber(value)}`).join("; ");
    rows.push({ label: "Equilíbrios", value: constants || `nenhum válido para todo ${t}` });
  }
  if (sim.errors) {
    rows.push({ label: "Erro de Euler", value: describe(sim.errors.euler) });
    rows.push({ label: "Erro do RK4", value: describe(sim.errors.rk4) });
  } else {
    rows.push({ label: "Euler vs. RK4", value: describe(sim.gap) });
  }
  for (const [name, { status, t: times }] of [
    ["Euler", sim.euler],
    ["RK4", sim.rk4],
  ] as const) {
    if (status === "DIVERGED") {
      const last = formatNumber(times.at(-1) ?? 0);
      rows.push({ label: `${name} divergiu`, value: `após ${t} = ${last}` });
    }
  }
  return rows;
}

export function Diagnostics({ rows }: { rows: DiagnosticRow[] }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Diagnóstico numérico</caption>
      <tbody>
        {rows.map(({ label, value }) => (
          <tr key={label} className="border-t border-border">
            <th scope="row" className="w-36 px-4 py-1.5 text-left font-normal text-muted">
              {label}
            </th>
            <td className="num px-4 py-1.5">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
