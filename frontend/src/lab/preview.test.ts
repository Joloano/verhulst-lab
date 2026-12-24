import { afterEach, describe, expect, it, vi } from "vitest";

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

/** Tudo o que se pediu ao canvas, na ordem. */
function record(drawn: Figure) {
  const calls: [string, ...unknown[]][] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get: (_, name: string) => (...args: unknown[]) => {
      calls.push([name, ...args]);
      return { width: 30 };
    },
    set: () => true,
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  expect(drawPreview(document.createElement("canvas"), drawn, area)).toBe(true);
  return calls;
}

it("converte os dados para a posição na tela e interrompe a linha nas lacunas", () => {
  const calls = record(figure);
  const curve = calls.slice(calls.findIndex(([name]) => name === "clip"));
  const moves = curve.filter(([name]) => name === "moveTo" || name === "lineTo");
  expect(moves).toEqual([["moveTo", 60, 136], ["lineTo", 110, 86], ["moveTo", 160, 36]]);
});

describe("plano de fase", () => {
  const mark = (x: number, y: number) => ({
    mode: "markers", x: [x], y: [y], cliponaxis: false,
    marker: { symbol: "circle", size: 10, color: "blue" },
  });
  const note = (x: number, text: string, xanchor = "left") => ({
    x, y: 50, text, xanchor, xshift: xanchor === "left" ? 8 : -8, yshift: 4, bgcolor: "white",
  });

  it("vira a seta para onde a curva vai e só desenha a ponta", () => {
    const arrow = {
      mode: "markers", x: [5, 5, null], y: [20, 50, null],
      marker: { symbol: "arrow", size: [0, 16, 0], color: "blue", line: { width: 0 } },
    };
    const calls = record({ data: [arrow], layout: {} } as unknown as Figure);
    const drawing = calls.slice(calls.findIndex(([name]) => name === "clip"));
    const path = drawing.filter(([name]) => name === "moveTo" || name === "lineTo");
    // Subindo, a ponta fica no ponto, e a base, abaixo dela.
    expect(path).toHaveLength(3);
    expect(path[0]).toEqual(["moveTo", 110, 86]);
    for (const [, , y] of path.slice(1)) expect(y).toBeCloseTo(86 + 15.2);
    expect(drawing.some(([name]) => name === "stroke")).toBe(false);
  });

  it("deixa sair dos eixos um ponto na borda, e esconde o que está fora da vista", () => {
    const layout = { annotations: [note(0, "sela"), note(30, "longe"), note(10, "início", "right")] };
    const calls = record({ data: [mark(0, 0), mark(30, 50)], layout } as unknown as Figure);
    const after = calls.slice(calls.findIndex(([name]) => name === "restore"));
    expect(after.filter(([name]) => name === "arc").map(([, x, y]) => [x, y])).toEqual([[60, 136]]);
    expect(after.filter(([name]) => name === "fillText")).toEqual([
      ["fillText", "sela", 69, 81],
      ["fillText", "início", 151, 81],
    ]);
  });

  it("desenha o pontilhado de Euler", () => {
    const line = { color: "red", width: 1.5, dash: "dot" };
    const calls = record({ data: [{ mode: "lines", x: [0, 1], y: [0, 1], line }], layout: {} } as unknown as Figure);
    expect(calls.filter(([name]) => name === "setLineDash")).toEqual([
      ["setLineDash", [3, 3]],
      ["setLineDash", []],
    ]);
  });
});

it("sombreia uma faixa por baixo da curva e escreve a frase em duas linhas", () => {
  const layout = {
    // Passa da área visível, que começa em zero.
    shapes: [{ y0: -30, y1: 50, fillcolor: "gray" }],
    annotations: [{
      x: 10, y: 25, text: "uma<br>duas", xanchor: "right", yanchor: "middle", xshift: -6, yshift: 0,
      bgcolor: "gray",
    }],
  };
  const calls = record({ ...figure, layout } as unknown as Figure);
  const band = calls.findIndex(([name, ...at]) => name === "fillRect" && at[1] === 86);
  expect(calls[band]).toEqual(["fillRect", 60, 86, 100, 50]);
  expect(band).toBeLessThan(calls.findIndex(([name]) => name === "clip"));
  const after = calls.slice(calls.findIndex(([name]) => name === "restore"));
  // Centrada em y = 25, que fica em 111 na tela.
  expect(after.filter(([name]) => name === "fillRect")).toEqual([["fillRect", 122, 94, 32, 34]]);
  expect(after.filter(([name]) => name === "fillText")).toEqual([
    ["fillText", "uma", 153, 110],
    ["fillText", "duas", 153, 127],
  ]);
});

it("sem canvas, deixa o desenho para o Plotly", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  expect(drawPreview(document.createElement("canvas"), figure, area)).toBe(false);
});
