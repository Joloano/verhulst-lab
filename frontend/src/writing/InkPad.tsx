import { type PointerEvent, useEffect, useRef, useState } from "react";

import { drawInk, type Point, type Stroke } from "./ink";

interface Props {
  strokes: readonly Stroke[];
  onStroke: (stroke: Stroke) => void;
}

/** Área de escrita com dedo, caneta ou mouse. */
export function InkPad({ strokes, onStroke }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef<Point[] | null>(null);
  const pointer = useRef<number | null>(null);
  /** Quem escreve com caneta apoia a mão na tela: depois da caneta, o toque é ignorado. */
  const usesPen = useRef(false);
  const [size, setSize] = useState({ width: 0, height: 0 });

  function paint() {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, element.width, element.height);
    drawInk(context, current.current ? [...strokes, current.current] : strokes);
  }

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const ratio = window.devicePixelRatio || 1;
    element.width = Math.round(size.width * ratio);
    element.height = Math.round(size.height * ratio);
  }, [size]);

  useEffect(paint);

  function locate(event: PointerEvent<HTMLCanvasElement>, source: { clientX: number; clientY: number }) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: source.clientX - box.left, y: source.clientY - box.top };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (event.pointerType === "pen") usesPen.current = true;
    const palm = usesPen.current && event.pointerType === "touch";
    if (palm || current.current || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointer.current = event.pointerId;
    current.current = [locate(event, event)];
    paint();
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!current.current || event.pointerId !== pointer.current) return;
    // Pontos intermediários que o navegador juntou em um só evento.
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length > 0 ? samples : [event]) {
      current.current.push(locate(event, sample));
    }
    paint();
  }

  function finish(event: PointerEvent<HTMLCanvasElement>) {
    if (!current.current || event.pointerId !== pointer.current) return;
    const stroke = current.current;
    current.current = null;
    pointer.current = null;
    onStroke(stroke);
  }

  return (
    <div className="relative">
      <canvas
        ref={canvas}
        role="img"
        aria-label="Área para escrever a conta à mão"
        className="block h-64 w-full cursor-crosshair touch-none rounded border border-control bg-surface select-none"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
      {strokes.length === 0 && (
        <p className="pointer-events-none absolute inset-x-0 top-3 text-center text-sm text-muted">
          Escreva uma conta por vez, com dedo, caneta ou mouse
        </p>
      )}
    </div>
  );
}
