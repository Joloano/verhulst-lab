import type { PointerEvent, ReactNode, Ref } from "react";

import { formatNumber } from "../format";

const WIDTH = 640;
const HEIGHT = 340;
const AREA = { left: 58, right: 16, top: 16, bottom: 46 };

export interface Line {
  t: number[];
  y: number[];
  color: string;
  dashed?: boolean;
  /** Uma de muitas linhas do mesmo tipo: mais fina e sem entrada na legenda. */
  isMinor?: boolean;
  label: string;
}

interface Props {
  label: string;
  xMax: number;
  /** Zero, salvo quando o que se mede pode ser negativo. */
  yMin?: number;
  yMax: number;
  xLabel: string;
  yLabel: string;
  lines?: Line[];
  points?: { t: number; y: number }[];
  legend?: boolean;
  children?: ReactNode;
  svgRef?: Ref<SVGSVGElement>;
  onPointerDown?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerMove?: (event: PointerEvent<SVGSVGElement>) => void;
  onPointerUp?: (event: PointerEvent<SVGSVGElement>) => void;
}

/** Posição do ponteiro em unidades dos eixos, ou `null` fora da área do gráfico. */
export function locate(
  event: PointerEvent<SVGSVGElement>,
  { xMax, yMin = 0, yMax }: Pick<Props, "xMax" | "yMin" | "yMax">,
) {
  const box = event.currentTarget.getBoundingClientRect();
  const x = ((event.clientX - box.left) / box.width) * WIDTH;
  const y = ((event.clientY - box.top) / box.height) * HEIGHT;
  const t = ((x - AREA.left) / (WIDTH - AREA.left - AREA.right)) * xMax;
  const part = (HEIGHT - AREA.bottom - y) / (HEIGHT - AREA.top - AREA.bottom);
  const value = yMin + part * (yMax - yMin);
  if (t < -xMax * 0.03 || t > xMax * 1.03) return null;
  return { t: Math.min(xMax, Math.max(0, t)), y: Math.min(yMax, Math.max(yMin, value)) };
}

/** Gráfico leve em SVG para as atividades; o Estúdio usa o Plotly. */
export function Chart(props: Props) {
  const { xMax, yMin = 0, yMax, lines = [], points = [], legend = true } = props;
  const x = (t: number) => AREA.left + (t / xMax) * (WIDTH - AREA.left - AREA.right);
  const y = (v: number) =>
    HEIGHT -
    AREA.bottom -
    ((Math.min(yMax, Math.max(yMin, v)) - yMin) / (yMax - yMin)) *
      (HEIGHT - AREA.top - AREA.bottom);
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const heightAt = (part: number) => yMin + part * (yMax - yMin);
  return (
    <figure>
      <svg
        ref={props.svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={props.label}
        className={`block w-full border border-border bg-surface ${props.onPointerDown ? "cursor-crosshair touch-none" : ""}`}
        onPointerDown={props.onPointerDown}
        onPointerMove={props.onPointerMove}
        onPointerUp={props.onPointerUp}
        onPointerCancel={props.onPointerUp}
      >
        {ticks.map((part) => (
          <g key={part} fontSize="13" fill="var(--muted)">
            <path
              d={`M${AREA.left} ${y(heightAt(part))}H${WIDTH - AREA.right}`}
              stroke={yMin < 0 && heightAt(part) === 0 ? "var(--muted)" : "var(--border)"}
            />
            <text x={AREA.left - 8} y={y(heightAt(part)) + 4} textAnchor="end">
              {formatNumber(heightAt(part))}
            </text>
            <text x={x(part * xMax)} y={HEIGHT - AREA.bottom + 18} textAnchor="middle">
              {formatNumber(part * xMax)}
            </text>
          </g>
        ))}
        <path
          d={`M${AREA.left} ${AREA.top}V${HEIGHT - AREA.bottom}H${WIDTH - AREA.right}`}
          fill="none"
          stroke="var(--muted)"
        />
        <g fontSize="13" fill="var(--text)">
          <text x={WIDTH - AREA.right} y={HEIGHT - 8} textAnchor="end">
            {props.xLabel}
          </text>
          <text transform={`translate(14 ${HEIGHT - AREA.bottom}) rotate(-90)`} textAnchor="start">
            {props.yLabel}
          </text>
        </g>
        {lines.map((line, i) => (
          <polyline
            key={`${line.label}-${i}`}
            points={line.t
              .map((t, j) => `${x(t).toFixed(1)},${y(line.y[j] ?? 0).toFixed(1)}`)
              .join(" ")}
            fill="none"
            stroke={line.color}
            strokeWidth={line.isMinor ? 1.5 : 3}
            strokeLinejoin="round"
            strokeDasharray={line.dashed ? "7 6" : undefined}
          />
        ))}
        {points.map((point) => (
          <circle
            key={point.t}
            cx={x(point.t)}
            cy={y(point.y)}
            r="5"
            fill="var(--curve-euler)"
            stroke="var(--surface)"
            strokeWidth="1.5"
          />
        ))}
        {props.children}
      </svg>
      {legend && lines.length > 0 && (
        <figcaption className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {lines
            .filter((line) => !line.isMinor)
            .map((line) => (
              <span key={line.label} className="flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="w-6 border-t-[3px]"
                  style={{ borderColor: line.color, borderStyle: line.dashed ? "dashed" : "solid" }}
                />
                {line.label}
              </span>
            ))}
        </figcaption>
      )}
    </figure>
  );
}
