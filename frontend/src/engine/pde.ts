/** Calor em uma barra (`u_t = α u_xx`) e corda vibrante (`u_tt = c² u_xx`), de 0 a L. */

export type FieldModel = "heat" | "wave";
/** Pontas a zero (gelo, corda presa) ou barra isolada, por onde o calor não sai. */
export type Ends = "fixed" | "insulated";
export type Profile = (x: number) => number;

/** Intervalos da integração de Simpson; par, e fino o bastante para o maior harmônico. */
const PANELS = 800;
export const MAX_TERMS = 50;

function integral(g: Profile, length: number): number {
  const h = length / PANELS;
  let sum = g(0) + g(length);
  for (let i = 1; i < PANELS; i += 1) sum += (i % 2 === 1 ? 4 : 2) * g(i * h);
  return (sum * h) / 3;
}

/** Coeficientes de Fourier: senos com as pontas a zero, cossenos na barra isolada. */
export function coefficients(f: Profile, length: number, ends: Ends, terms: number): number[] {
  const base = ends === "fixed" ? Math.sin : Math.cos;
  return Array.from({ length: terms }, (_, i) => {
    const n = ends === "fixed" ? i + 1 : i;
    const value = integral((x) => f(x) * base((n * Math.PI * x) / length), length);
    // O termo constante da série de cossenos é a média.
    return (value * (ends === "insulated" && n === 0 ? 1 : 2)) / length;
  });
}

interface Medium {
  model: FieldModel;
  ends: Ends;
  length: number;
  /** Difusividade α, no calor; velocidade c, na corda. */
  speed: number;
}

/** Solução em série, somando os coeficientes dados. A corda parte do repouso. */
export function seriesSolution(coefs: readonly number[], medium: Medium) {
  const { model, ends, length, speed } = medium;
  return (x: number, t: number): number =>
    coefs.reduce((total, coefficient, i) => {
      const n = ends === "fixed" ? i + 1 : i;
      const k = (n * Math.PI) / length;
      const shape = ends === "fixed" ? Math.sin(k * x) : Math.cos(k * x);
      const time = model === "heat" ? Math.exp(-speed * k * k * t) : Math.cos(k * speed * t);
      return total + coefficient * shape * time;
    }, 0);
}

export const CELLS = 40;
const MAX_FRAMES = 8000;

export interface Grid {
  dt: number;
  /** Uma linha por instante, com `CELLS + 1` pontos. */
  frames: Float64Array[];
  /** A conta explodiu: o passo é grande demais para a malha. */
  unstable: boolean;
}

/**
 * Diferenças finitas explícitas. `ratio` é αΔt/Δx² no calor, estável até 1/2, e cΔt/Δx na corda,
 * estável até 1. Passar do limite é permitido: ver a conta explodir ensina por que ele existe.
 */
export function finiteDifferences(f: Profile, medium: Medium, ratio: number, tMax: number): Grid {
  const { model, ends, length, speed } = medium;
  const dx = length / CELLS;
  const dt = model === "heat" ? (ratio * dx * dx) / speed : (ratio * dx) / speed;
  const steps = Math.ceil(tMax / dt);
  if (!(dt > 0) || steps > MAX_FRAMES) {
    throw new RangeError("Diminua o tempo final ou a velocidade para a malha numérica.");
  }
  const first = Float64Array.from({ length: CELLS + 1 }, (_, i) => f(i * dx));
  if (ends === "fixed") first[0] = first[CELLS] = 0;
  const scale = first.reduce((top, value) => Math.max(top, Math.abs(value)), 1e-9);
  const frames = [first];
  let unstable = false;
  const at = (row: Float64Array, i: number) => {
    // Na barra isolada, o vizinho de fora é o reflexo do de dentro: derivada nula na ponta.
    const inside = i < 0 ? 1 : i > CELLS ? CELLS - 1 : i;
    return row[inside] as number;
  };
  for (let step = 1; step <= steps && !unstable; step += 1) {
    const now = frames[step - 1] as Float64Array;
    const before = frames[step - 2];
    const next = new Float64Array(CELLS + 1);
    for (let i = 0; i <= CELLS; i += 1) {
      if (ends === "fixed" && (i === 0 || i === CELLS)) continue;
      const bend = at(now, i - 1) - 2 * at(now, i) + at(now, i + 1);
      if (model === "heat") next[i] = at(now, i) + ratio * bend;
      // O primeiro passo usa a velocidade inicial nula.
      else if (!before) next[i] = at(now, i) + (ratio * ratio * bend) / 2;
      else next[i] = 2 * at(now, i) - at(before, i) + ratio * ratio * bend;
      if (Math.abs(next[i] as number) > 5 * scale) unstable = true;
    }
    frames.push(next);
  }
  return { dt, frames, unstable };
}

export const frameAt = ({ dt, frames }: Grid, t: number): Float64Array =>
  frames[Math.min(frames.length - 1, Math.round(t / dt))] as Float64Array;
