import { logisticSolution } from "../engine/integrators";

const WIDTH = 640;
const HEIGHT = 400;
const LEFT = 56;
const BOTTOM = 348;
const TOP = 56;
const [R, K, P0, T_MAX] = [0.5, 100, 10, 18];

const solution = logisticSolution(R, K, P0);
const x = (t: number) => LEFT + (t / T_MAX) * (WIDTH - LEFT - 24);
const y = (p: number) => BOTTOM - (p / K) * (BOTTOM - TOP);
const curve = Array.from({ length: 121 }, (_, i) => {
  const t = (i / 120) * T_MAX;
  return `${i === 0 ? "M" : "L"}${x(t).toFixed(1)} ${y(solution(t)).toFixed(1)}`;
}).join("");
/** Instante da inflexão: P(t) = K/2. */
const tInflection = Math.log((K - P0) / P0) / R;

/** A curva que dá nome ao sistema, calculada pelo mesmo motor do Estúdio. */
export function LogisticFigure() {
  const [ix, iy] = [x(tInflection), y(K / 2)];
  return (
    <figure className="w-full max-w-2xl rounded border-2 border-chalk/50 bg-board p-6 text-chalk">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label="Curva logística: a população cresce, passa pela inflexão em K/2 e se aproxima de K"
        className="block w-full"
      >
        <g stroke="var(--chalk)" opacity="0.25">
          <path d={`M${LEFT} ${iy}H${WIDTH - 24}M${ix} ${TOP}V${BOTTOM}`} />
        </g>
        <path
          d={`M${LEFT} 24V${BOTTOM}H${WIDTH - 12}`}
          fill="none"
          stroke="var(--chalk)"
          strokeWidth="2"
        />
        <path
          d={`M${LEFT} ${y(K)}H${WIDTH - 24}`}
          stroke="var(--chalk-coral)"
          strokeWidth="2.5"
          strokeDasharray="6 5"
        />
        <path
          d={curve}
          fill="none"
          stroke="var(--chalk-yellow)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle cx={ix} cy={iy} r="7" fill="var(--chalk)" stroke="var(--board)" strokeWidth="3" />
        <g fill="var(--chalk)" fontSize="17">
          <text x={LEFT - 12} y={y(K) + 5} textAnchor="end" fontStyle="italic">
            K
          </text>
          <text x={LEFT - 12} y={iy + 5} textAnchor="end" fontStyle="italic">
            K/2
          </text>
          <text x={LEFT - 12} y={y(P0) + 5} textAnchor="end" fontStyle="italic">
            P₀
          </text>
          <text x={LEFT + 12} y={y(K) - 12}>
            Capacidade do ambiente
          </text>
          <text x={ix + 18} y={iy + 24}>
            Crescimento mais rápido
          </text>
          <text x={WIDTH - 24} y={BOTTOM + 26} textAnchor="end">
            tempo
          </text>
        </g>
      </svg>
      <figcaption className="mt-3 text-base">
        Quantos peixes um lago comporta? A resposta começa com um problema, não com uma fórmula.
      </figcaption>
    </figure>
  );
}
