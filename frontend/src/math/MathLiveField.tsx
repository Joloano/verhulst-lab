import { MathfieldElement } from "mathlive";
import "mathlive/fonts.css";
import { useEffect, useRef } from "react";

import { plainLatex } from "./plainLatex";
import { speakPortuguese } from "./spokenEditor";

MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

export interface MathFieldProps {
  value: string;
  onChange: (latex: string) => void;
  label: string;
  invalid?: boolean;
  onEnter?: () => void;
  autoFocus?: boolean;
  /** Botões para montar frações, raízes e integrais sem conhecer LaTeX. */
  palette?: boolean;
}

/** Atalhos que trocariam uma conta comum: em `v = gt`, `gt` viraria `>`; `dt` ganharia outro `d`. */
const UNWANTED = new Set(["gt", "lt", "dx", "dy", "dt"]);
/** Funções com o nome usado no Brasil. Sem isto, `sen u` seria um produto de letras. */
const BRAZILIAN = Object.fromEntries(
  ["sen", "arcsen", "senh", "tgh", "cossec", "degrau"].map((name) => [
    name,
    `\\operatorname{${name}}`,
  ]),
);
/** O atalho do editor abriria os limites, e o resto da conta entraria neles. */
const INDEFINITE = { int: String.raw`\int` };

const PALETTE = [
  { label: "Fração", face: "a⁄b", latex: String.raw`\frac{#@}{#?}` },
  { label: "Potência", face: "xⁿ", latex: "#@^{#?}" },
  { label: "Exponencial", face: "eˣ", latex: "e^{#?}" },
  { label: "Raiz", face: "√", latex: String.raw`\sqrt{#0}` },
  { label: "Logaritmo natural", face: "ln", latex: String.raw`\ln\left(#0\right)` },
  { label: "Integral", face: "∫", latex: String.raw`\int #0` },
  { label: "Derivada dP/dt", face: "dP/dt", latex: String.raw`\frac{dP}{dt}` },
  { label: "Segunda derivada", face: "d²x/dt²", latex: String.raw`\frac{d^{2}x}{dt^{2}}` },
] as const;

export default function MathLiveField(props: MathFieldProps) {
  const { value, onChange, label, invalid = false, onEnter, autoFocus, palette = false } = props;
  const host = useRef<HTMLDivElement>(null);
  const field = useRef<MathfieldElement | null>(null);
  const voice = useRef<ReturnType<typeof speakPortuguese> | null>(null);
  const emit = useRef(onChange);
  const enter = useRef(onEnter);
  const focusFirst = useRef(autoFocus);

  useEffect(() => {
    emit.current = onChange;
    enter.current = onEnter;
  }, [onChange, onEnter]);

  useEffect(() => {
    const element = new MathfieldElement();
    element.className = "math-field";
    const handleInput = () => emit.current(plainLatex(element.value));
    element.addEventListener("input", handleInput);
    // Diálogos modais ficam na camada superior: fora deles, o teclado virtual não aparece.
    const placeKeyboard = () => {
      window.mathVirtualKeyboard.container = element.closest("dialog") ?? document.body;
    };
    element.addEventListener("focusin", placeKeyboard);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || !enter.current) return;
      event.preventDefault();
      enter.current();
    };
    element.addEventListener("keydown", handleKey);
    host.current?.append(element);
    const known = Object.entries(element.inlineShortcuts).filter(([typed]) => !UNWANTED.has(typed));
    element.inlineShortcuts = { ...Object.fromEntries(known), ...BRAZILIAN, ...INDEFINITE };
    field.current = element;
    voice.current = speakPortuguese(element);
    if (focusFirst.current) element.focus();
    return () => {
      element.removeEventListener("input", handleInput);
      element.removeEventListener("focusin", placeKeyboard);
      element.removeEventListener("keydown", handleKey);
      voice.current?.stop();
      element.remove();
      field.current = null;
    };
  }, []);

  useEffect(() => {
    const element = field.current;
    // Só escreve quando a mudança vem de fora, para não mover o cursor de quem digita.
    if (element && plainLatex(element.value) !== value) {
      element.setValue(value, { silenceNotifications: true });
    }
  }, [value]);

  useEffect(() => {
    field.current?.setAttribute("aria-label", label);
    field.current?.setAttribute("aria-invalid", String(invalid));
  }, [label, invalid]);

  useEffect(() => voice.current?.update(label), [label, value]);

  return (
    <>
      <div ref={host} />
      {palette && (
        <div role="group" aria-label={`Inserir em ${label}`} className="mt-1 flex flex-wrap gap-1">
          {PALETTE.map((item) => (
            <button
              key={item.label}
              type="button"
              title={item.label}
              // Sem isto, o clique tiraria o cursor do lugar antes de inserir.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => {
                field.current?.insert(item.latex, { focus: true, selectionMode: "placeholder" });
                emit.current(plainLatex(field.current?.value ?? ""));
              }}
              className="num relative h-8 min-w-9 rounded border border-border bg-surface px-2 text-sm hover:border-accent hover:bg-surface-muted pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            >
              <span aria-hidden="true">{item.face}</span>
              <span className="sr-only">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}
