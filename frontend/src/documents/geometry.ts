import type { CropRect } from "../api/graphs";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Converte dois cantos em pixels da tela para um recorte normalizado e limitado à página. */
export function toCropRect(start: Point, end: Point, page: Size): CropRect {
  const [left, right] = [start.x, end.x].map((x) => clamp(x / page.width)).sort((a, b) => a - b);
  const [top, bottom] = [start.y, end.y].map((y) => clamp(y / page.height)).sort((a, b) => a - b);
  const x = left ?? 0;
  const y = top ?? 0;
  return { x, y, w: (right ?? 0) - x, h: (bottom ?? 0) - y };
}

/** Menor lado aceito, em pixels da tela: abaixo disso foi um clique, não uma seleção. */
const MIN_SELECTION = 8;

export const isSelection = (rect: CropRect, page: Size) =>
  rect.w * page.width >= MIN_SELECTION && rect.h * page.height >= MIN_SELECTION;

/** Quantos pinos anteriores ficariam sob este; usado para afastá-los lado a lado. */
export function stackIndexes(rects: CropRect[], page: Size, pinSize: number): number[] {
  const corners = rects.map((r) => ({ x: (r.x + r.w) * page.width, y: r.y * page.height }));
  return corners.map(
    (corner, i) =>
      corners
        .slice(0, i)
        .filter((other) => Math.hypot(corner.x - other.x, corner.y - other.y) < pinSize).length,
  );
}

/** Pixels inteiros da fonte cobertos pelo recorte. */
export function toPixels(rect: CropRect, source: Size) {
  const left = Math.floor(rect.x * source.width);
  const top = Math.floor(rect.y * source.height);
  const right = Math.min(source.width, Math.ceil((rect.x + rect.w) * source.width));
  const bottom = Math.min(source.height, Math.ceil((rect.y + rect.h) * source.height));
  return { left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) };
}
