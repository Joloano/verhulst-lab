import { MathfieldElement } from "mathlive";
import "mathlive/fonts.css";
import { useEffect, useRef } from "react";

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

export interface MathFieldProps {
  value: string;
  onChange: (latex: string) => void;
  label: string;
  invalid?: boolean;
}

export default function MathLiveField({ value, onChange, label, invalid = false }: MathFieldProps) {
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  const emit = useRef(onChange);

  useEffect(() => {
    emit.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const element = new MathfieldElement();
    element.className = "math-field";
    const handleInput = () => emit.current(element.value);
    element.addEventListener("input", handleInput);
    // Diálogos modais ficam na camada superior: fora deles, o teclado virtual não aparece.
    const placeKeyboard = () => {
      window.mathVirtualKeyboard.container = element.closest("dialog") ?? document.body;
    };
    element.addEventListener("focusin", placeKeyboard);
    host.current?.append(element);
    field.current = element;
    return () => {
      element.removeEventListener("input", handleInput);
      element.removeEventListener("focusin", placeKeyboard);
      element.remove();
      field.current = null;
    };
  }, []);

  useEffect(() => {
    const element = field.current;
    // Só escreve quando a mudança vem de fora, para não mover o cursor de quem digita.
    if (element && element.value !== value) {
      element.setValue(value, { silenceNotifications: true });
    }
  }, [value]);

  useEffect(() => {
    field.current?.setAttribute("aria-label", label);
    field.current?.setAttribute("aria-invalid", String(invalid));
  }, [label, invalid]);

  return <div ref={host} />;
}
