import { X } from "lucide-react";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

interface Props {
  title: string;
  onClose: () => void;
  size?: "normal" | "wide";
  children: ReactNode;
}

/**
 * Diálogo modal nativo: prende o foco, fecha com Esc e devolve o foco a quem o abriu. Monte-o só
 * enquanto aberto.
 */
export function Dialog({ title, onClose, size = "normal", children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // Antes de sair da página, e não depois: só um diálogo fechado ali dentro devolve o foco.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={`m-auto w-full border border-border bg-surface text-text backdrop:bg-text/30 ${size === "wide" ? "max-w-3xl" : "max-w-lg"}`}
    >
      <div className="flex h-12 items-center justify-between border-b border-border px-4">
        <h2 id={titleId} className="text-sm font-semibold">
          {title}
        </h2>
        <button type="button" aria-label="Fechar" onClick={onClose} className="p-1 text-muted">
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <div className="p-4">{children}</div>
    </dialog>
  );
}
