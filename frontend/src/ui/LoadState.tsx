import { Button } from "./Button";

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="m-4 flex w-fit items-center gap-3 border border-border bg-surface p-4 text-sm text-danger"
    >
      {message}
      <Button onClick={onRetry}>Tentar de novo</Button>
    </div>
  );
}

export const Loading = ({ label = "Carregando…" }: { label?: string }) => (
  <p role="status" className="m-4 w-fit bg-surface px-4 py-2 text-sm text-muted">
    {label}
  </p>
);
