import type { ParsedEquation } from "../api/math";
import type { ErrorMetrics } from "../engine/integrators";
import type { PlaneEquilibrium } from "../engine/system";
import { formatNumber } from "../format";
import { PLANE_STABILITY, STABILITY } from "./figure";
import type { MotionSimulation, Simulation, SystemSimulation } from "./simulation";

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

/** Equilíbrios do sistema, com o tipo de cada um. */
function planeText(names: [string, string], equilibria: SystemSimulation["equilibria"]): string {
  if (!equilibria) return `mudam com o tempo`;
  const pair = names.join(", ");
  const at = (x: number, y: number) => `(${pair}) = (${formatNumber(x)}; ${formatNumber(y)})`;
  const isLine = equilibria.length > 3 && equilibria.every((e) => e.stability === "degenerate");
  const [first] = equilibria;
  if (isLine && first) {
    // Como na epidemia: sem infectados, nada muda, seja qual for o número de suscetíveis.
    const [x, y] = names;
    if (equilibria.every((e) => e.y === first.y))
      return `${y} = ${formatNumber(first.y)}, com qualquer ${x}`;
    if (equilibria.every((e) => e.x === first.x))
      return `${x} = ${formatNumber(first.x)}, com qualquer ${y}`;
    return `há uma curva deles, que passa por ${at(first.x, first.y)}`;
  }
  return (
    equilibria
      .map(({ x, y, stability }) => `${at(x, y)}, ${PLANE_STABILITY[stability].label}`)
      .join("; ") || "nenhum"
  );
}

function eigenvalueText({ middle, spread, isComplex }: PlaneEquilibrium["eigenvalues"]): string {
  if (spread === 0) return `${formatNumber(middle)}, duplo`;
  if (!isComplex) return `${formatNumber(middle - spread)} e ${formatNumber(middle + spread)}`;
  return `${middle === 0 ? "" : `${formatNumber(middle)} `}± ${formatNumber(spread)}i`;
}

function systemRows(equation: ParsedEquation, sim: SystemSimulation): DiagnosticRow[] {
  const names: [string, string] = [equation.dependent_var, equation.second?.dependent_var ?? ""];
  const { rk4, equilibria, isLinear } = sim;
  const reach = (values: number[]) => minMax(values).map(formatNumber).join(" a ");
  const [origin] = equilibria ?? [];
  return [
    // O que está fora do plano de fase não foi procurado.
    { label: "Equilíbrios no gráfico", value: planeText(names, equilibria) },
    ...(isLinear && origin
      ? [{ label: "Autovalores", value: eigenvalueText(origin.eigenvalues) }]
      : []),
    // Se o cálculo divergiu, a última linha da tabela diz quando.
    ...(rk4.status === "OK"
      ? [{ label: "Alcance", value: `${names[0]}: ${reach(rk4.y)}; ${names[1]}: ${reach(rk4.v)}` }]
      : []),
    ...sim.gap.map((gap, i) => ({
      label: `Euler vs. RK4, ${names[i] ?? ""}`,
      value: describe(gap),
    })),
  ];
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
  const rows: DiagnosticRow[] =
    sim.kind === "motion"
      ? motionRows(equation, sim)
      : sim.kind === "system"
        ? systemRows(equation, sim)
        : [];
  const extinction = sim.kind === "ode" ? sim.extinction : null;
  if (extinction !== null) {
    const value = `em ${t} = ${formatNumber(extinction)}; uma população acaba aí`;
    rows.push({ label: `${y} chega a zero`, value });
  }
  if (sim.kind !== "ode") {
    // As linhas próprias do movimento e do sistema já estão acima.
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
  if (sim.kind === "system") {
    // Sem solução exata, a distância entre os métodos já está acima.
  } else if (sim.errors) {
    rows.push({ label: "Erro de Euler", value: describe(sim.errors.euler) });
    rows.push({ label: "Erro do RK4", value: describe(sim.errors.rk4) });
  } else {
    rows.push({ label: "Euler vs. RK4", value: describe(sim.gap) });
  }
  for (const [name, { status, t: times }] of [
    ["Euler", sim.euler],
    ["RK4", sim.rk4],
  ] as const) {
    // Depois que a população acaba, não importa até onde a conta foi.
    if (status === "DIVERGED" && extinction === null) {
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
