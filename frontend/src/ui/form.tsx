import type { ReactNode } from "react";

export const inputClass =
  "w-full rounded border border-control bg-surface px-2 py-1.5 text-sm placeholder:text-muted";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-muted">{hint}</span>}
    </label>
  );
}

/** Aviso sobre o que vai acontecer com o que a pessoa envia. */
export const Note = ({ children }: { children: ReactNode }) => (
  <p className="border-l-4 border-accent bg-surface-muted px-3 py-2 text-sm">{children}</p>
);

export function ShowTyped({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="accent-accent"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      Mostrar o que digitei
    </label>
  );
}

export function FormError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-sm text-danger">
      {message}
    </p>
  ) : null;
}
