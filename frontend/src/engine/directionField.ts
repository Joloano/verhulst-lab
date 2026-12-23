import type { RhsFunction } from "./evaluator";

export interface FieldBounds {
  tMin: number;
  tMax: number;
  yMin: number;
  yMax: number;
}

/** Segmento centrado em (t, y), com extremos em (t ± dt, y ± dy). */
export interface FieldSegment {
  t: number;
  y: number;
  dt: number;
  dy: number;
  slope: number;
}

/** Fração da célula ocupada pelo segmento. */
const FILL = 0.7;

export function directionField(
  f: RhsFunction,
  { tMin, tMax, yMin, yMax }: FieldBounds,
  columns = 18,
  rows = 14,
): FieldSegment[] {
  const spanT = tMax - tMin;
  const spanY = yMax - yMin;
  if (!(spanT > 0) || !(spanY > 0)) throw new RangeError("Os eixos devem ser crescentes");
  const half = FILL / (2 * Math.max(columns, rows));
  const segments: FieldSegment[] = [];
  for (let column = 0; column < columns; column += 1) {
    for (let row = 0; row < rows; row += 1) {
      const t = tMin + ((column + 0.5) * spanT) / columns;
      const y = yMin + ((row + 0.5) * spanY) / rows;
      const slope = f(t, y);
      if (!Number.isFinite(slope)) continue;
      // Normaliza no espaço dos eixos para que todos tenham o mesmo comprimento relativo.
      const relative = (slope * spanT) / spanY;
      const length = Math.hypot(1, relative);
      segments.push({
        t,
        y,
        dt: (half / length) * spanT,
        dy: ((half * relative) / length) * spanY,
        slope,
      });
    }
  }
  return segments;
}
