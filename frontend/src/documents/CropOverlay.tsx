import { type PointerEvent, useRef } from "react";

import type { CropRect } from "../api/graphs";
import { COLORS } from "../theme";
import { isSelection, type Point, toCropRect } from "./geometry";

interface Props {
  onSelect: (rect: CropRect) => void;
}

/** Camada de mira sobre a página: arrastar um retângulo seleciona a equação. */
export function CropOverlay({ onSelect }: Props) {
  const start = useRef<Point | null>(null);

  function locate(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const point = { x: event.clientX - box.left, y: event.clientY - box.top };
    return { point, page: { width: box.width, height: box.height } };
  }

  function draw(canvas: HTMLCanvasElement, rect: CropRect | null) {
    // O tamanho interno acompanha o da tela para o traço não borrar com o zoom.
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
    const context = canvas.getContext("2d");
    if (!context || !rect) return;
    const { width, height } = canvas;
    const area = [rect.x * width, rect.y * height, rect.w * width, rect.h * height] as const;
    context.fillStyle = COLORS.text;
    context.globalAlpha = 0.25;
    context.fillRect(0, 0, width, height);
    context.globalAlpha = 1;
    context.clearRect(...area);
    context.strokeStyle = COLORS.rk4;
    context.lineWidth = 2;
    context.strokeRect(...area);
  }

  return (
    <canvas
      data-testid="crop-overlay"
      className="absolute inset-0 size-full cursor-crosshair touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = locate(event).point;
      }}
      onPointerMove={(event) => {
        if (!start.current) return;
        const { point, page } = locate(event);
        draw(event.currentTarget, toCropRect(start.current, point, page));
      }}
      onPointerUp={(event) => {
        if (!start.current) return;
        const { point, page } = locate(event);
        const rect = toCropRect(start.current, point, page);
        start.current = null;
        draw(event.currentTarget, null);
        if (isSelection(rect, page)) onSelect(rect);
      }}
      onPointerCancel={(event) => {
        start.current = null;
        draw(event.currentTarget, null);
      }}
    />
  );
}
