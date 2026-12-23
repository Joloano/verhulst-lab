import { afterEach, expect, it, vi } from "vitest";

import type { Figure } from "./figure";
import { drawPreview, ticks } from "./preview";

afterEach(() => vi.restoreAllMocks());

it("marca os eixos em passos de 1, 2 ou 5", () => {
  expect(ticks([0, 20], 670, 80)).toEqual([0, 5, 10, 15, 20]);
  expect(ticks([0, 118.8], 400, 40)).toEqual([0, 20, 40, 60, 80, 100]);
  expect(ticks([-5.4, 183], 670, 80)[0]).toBeCloseTo(0);
  expect(ticks([3, 3], 400, 40)).toEqual([]);
});

const figure = {
  data: [
    { mode: "lines", x: [0, 5, null, 10], y: [0, 50, null, 100], line: { color: "red", width: 2 } },
  ],
  layout: {},
} as unknown as Figure;
const area = {
  width: 180, height: 184, x: [0, 10], y: [0, 100],
  margin: { left: 60, right: 20, top: 36, bottom: 48 },
} as const;

it("converte os dados para a posição na tela e interrompe a linha nas lacunas", () => {
  const calls: [string, ...unknown[]][] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => (...args: unknown[]) => calls.push([name, ...args]),
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  expect(drawPreview(document.createElement("canvas"), figure, area)).toBe(true);
  const curve = calls.slice(calls.findIndex(([name]) => name === "clip"));
  const moves = curve.filter(([name]) => name === "moveTo" || name === "lineTo");
  expect(moves).toEqual([["moveTo", 60, 136], ["lineTo", 110, 86], ["moveTo", 160, 36]]);
});

it("sem canvas, deixa o desenho para o Plotly", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  expect(drawPreview(document.createElement("canvas"), figure, area)).toBe(false);
});
