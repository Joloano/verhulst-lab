import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { CELLS, frameAt } from "../engine/pde";
import { formatNumber } from "../format";
import { ticks } from "../lab/preview";
import { Button } from "../ui/Button";
import type { FieldSnapshot } from "./snapshot";
import type { FieldResult } from "./useField";

const WIDTH = 760;
const HEIGHT = 340;
const AREA = { left: 56, right: 16, top: 18, bottom: 42 };
const SAMPLES = 160;
/** Duração da animação completa, em segundos. */
const DURATION = 12;

/** Frio claro, quente em terracota: uma só cor, do claro ao escuro. */
function heatColor(share: number): string {
  const s = Math.min(1, Math.max(0, share));
  const mix = (from: number, to: number) => Math.round(from + (to - from) * s);
  return `rgb(${mix(246, 160)}, ${mix(238, 58)}, ${mix(228, 14)})`;
}

interface Props {
  snapshot: FieldSnapshot;
  result: FieldResult;
}

export function FieldGraph({ snapshot, result }: Props) {
  const { model, length, height, tMax, terms } = snapshot;
  const { profile, series, grid, gridError, coefs } = result;
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const gradient = useId();
  const clock = useRef(time);
  clock.current = time;

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = clock.current + ((now - last) / 1000 / DURATION) * tMax;
      last = now;
      if (next >= tMax) {
        setTime(tMax);
        setPlaying(false);
        return;
      }
      setTime(next);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, tMax]);

  const now = Math.min(time, tMax);
  const xs = Array.from({ length: SAMPLES + 1 }, (_, i) => (i * length) / SAMPLES);
  const start = xs.map(profile);
  const peak = start.reduce((top, value) => Math.max(top, Math.abs(value)), 0) || height;
  const [low, high] = model === "wave" ? [-peak * 1.15, peak * 1.15] : [Math.min(0, ...start), peak * 1.15];
  const toX = (x: number) => AREA.left + (x / length) * (WIDTH - AREA.left - AREA.right);
  const toY = (u: number) =>
    HEIGHT - AREA.bottom - ((u - low) / (high - low)) * (HEIGHT - AREA.top - AREA.bottom);
  const path = (values: ArrayLike<number>) =>
    Array.from(values, (u, i) => {
      const x = toX((i * length) / (values.length - 1));
      const y = Math.min(HEIGHT, Math.max(0, toY(u)));
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join("");
  const current = xs.map((x) => series(x, now));
  const numeric = grid && frameAt(grid, now);
  const middle = series(length / 2, now);
  const loudest = Math.max(...coefs.slice(0, 12).map(Math.abs), 1e-12);
  const label = model === "heat" ? "Temperatura ao longo da barra" : "Forma da corda";
  return (
    <div className="space-y-3 p-3">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label} className="block w-full">
        {ticks([low, high], HEIGHT, 50).map((u) => (
          <g key={`u${u}`} fontSize="12">
            <line
              x1={AREA.left}
              x2={WIDTH - AREA.right}
              y1={toY(u)}
              y2={toY(u)}
              stroke="var(--border)"
            />
            <text x={AREA.left - 8} y={toY(u) + 4} textAnchor="end" fill="var(--text)">
              {formatNumber(u)}
            </text>
          </g>
        ))}
        {ticks([0, length], WIDTH, 90).map((x) => (
          <text
            key={`x${x}`}
            x={toX(x)}
            y={HEIGHT - 22}
            fontSize="12"
            textAnchor="middle"
            fill="var(--text)"
          >
            {formatNumber(x)}
          </text>
        ))}
        <text x={(WIDTH + AREA.left) / 2} y={HEIGHT - 4} textAnchor="middle" fontSize="13" fill="var(--text)">
          x
        </text>
        <path d={path(start)} fill="none" stroke="var(--muted)" strokeDasharray="6 5" strokeWidth="1.5" />
        <path d={path(current)} fill="none" stroke="var(--curve-rk4)" strokeWidth="3" />
        {numeric &&
          Array.from(numeric, (u, i) => {
            const y = toY(u);
            return y < 0 || y > HEIGHT ? null : (
              <circle key={i} cx={toX((i * length) / CELLS)} cy={y} r="3" fill="var(--curve-euler)" />
            );
          })}
      </svg>
      {model === "heat" && (
        <svg viewBox={`0 0 ${WIDTH} 30`} aria-hidden="true" className="block w-full">
          <defs>
            <linearGradient id={gradient}>
              {current
                .filter((_, i) => i % 8 === 0)
                .map((u, i, all) => (
                  <stop key={i} offset={i / (all.length - 1)} stopColor={heatColor((u - low) / (peak - low))} />
                ))}
            </linearGradient>
          </defs>
          <rect x={AREA.left} y="2" width={WIDTH - AREA.left - AREA.right} height="26" rx="4" fill={`url(#${gradient})`} stroke="var(--control)" />
        </svg>
      )}
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="w-6 border-t-2 border-dashed border-muted" />
          Início
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="w-6 border-t-[3px] border-curve-rk4" />
          Série de Fourier, {terms} {terms === 1 ? "termo" : "termos"}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-2 rounded-full bg-curve-euler" />
          Diferenças finitas
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          onClick={() => {
            if (now >= tMax) setTime(0);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          {playing ? "Pausar" : "Animar"}
        </Button>
        <Button
          aria-label="Voltar ao início"
          onClick={() => {
            setPlaying(false);
            setTime(0);
          }}
        >
          <RotateCcw size={16} aria-hidden="true" />
        </Button>
        <input
          type="range"
          aria-label="Instante"
          min={0}
          max={tMax}
          step={tMax / 500}
          value={now}
          onChange={(event) => {
            setPlaying(false);
            setTime(event.target.valueAsNumber);
          }}
          className="min-w-40 flex-1 accent-accent"
        />
        <span className="num w-28 text-right text-sm">t = {formatNumber(now)}</span>
      </div>

      {(gridError || grid?.unstable) && (
        <p role="status" className="border-l-4 border-curve-euler bg-surface-muted px-3 py-2 text-sm">
          {gridError ??
            (model === "heat"
              ? "As diferenças finitas explodiram: com αΔt/Δx² acima de 1/2, o erro cresce a cada passo."
              : "As diferenças finitas explodiram: com cΔt/Δx acima de 1, a onda anda mais do que a malha acompanha.")}
        </p>
      )}

      <table className="w-full text-sm">
        <caption className="sr-only">Diagnóstico</caption>
        <tbody>
          <tr className="border-t border-border">
            <th scope="row" className="w-44 py-1.5 text-left font-normal text-muted">
              u no meio, agora
            </th>
            <td className="num py-1.5">{formatNumber(middle)}</td>
          </tr>
          {model === "wave" ? (
            <tr className="border-t border-border">
              <th scope="row" className="py-1.5 text-left font-normal text-muted">
                Período, 2L/c
              </th>
              <td className="num py-1.5">{formatNumber((2 * length) / snapshot.speed)}</td>
            </tr>
          ) : (
            <tr className="border-t border-border">
              <th scope="row" className="py-1.5 text-left font-normal text-muted">
                Depois de muito tempo
              </th>
              <td className="num py-1.5">
                {snapshot.ends === "fixed" ? "u = 0" : `u = ${formatNumber(coefs[0] ?? 0)}, a média inicial`}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      <figure>
        <figcaption className="mb-1 text-sm font-medium">
          {model === "wave" ? "Harmônicos: o timbre da corda" : "Peso de cada termo da série"}
        </figcaption>
        <div className="flex h-20 items-end gap-1">
          {coefs.slice(0, 12).map((coefficient, i) => {
            const n = snapshot.ends === "fixed" ? i + 1 : i;
            const used = i < terms;
            return (
              <div key={n} title={`n = ${n}: ${formatNumber(coefficient)}`} className="flex flex-1 flex-col items-center">
                <div
                  className={`w-full ${used ? "bg-curve-rk4" : "bg-border"}`}
                  style={{ height: `${Math.max(1, (Math.abs(coefficient) / loudest) * 56)}px` }}
                />
                <span className="num text-xs text-muted">{n}</span>
              </div>
            );
          })}
        </div>
      </figure>
    </div>
  );
}
