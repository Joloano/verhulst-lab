import { Check } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

interface Toast {
  id: number;
  message: string;
}

let current: Toast | null = null;
let nextId = 1;
const listeners = new Set<() => void>();

function set(toast: Toast | null) {
  current = toast;
  listeners.forEach((notify) => notify());
}

/** Confirma que uma ação deu certo. Erros ficam junto do campo ou botão que falhou. */
export function notify(message: string): void {
  set({ id: nextId, message });
  nextId += 1;
}

const DURATION_MS = 5000;

export function ToastRegion() {
  const toast = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => set(null), DURATION_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div
      role="status"
      aria-label="Confirmações"
      className="pointer-events-none fixed inset-x-4 bottom-4 z-30 flex justify-start"
    >
      {toast && (
        <p className="flex items-center gap-2 rounded bg-text px-4 py-3 text-sm text-surface">
          <Check size={16} aria-hidden="true" />
          {toast.message}
        </p>
      )}
    </div>
  );
}
