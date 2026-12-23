import { FieldGraph } from "./FieldGraph";
import type { FieldSnapshot } from "./snapshot";
import { useField } from "./useField";

/** Só o gráfico animado, para apresentar um estudo pronto. */
export function LiveField({ snapshot }: { snapshot: FieldSnapshot }) {
  const { result, error } = useField(snapshot);
  if (!result) return <p className="p-4 text-sm">{error ?? "Lendo f(x)…"}</p>;
  return <FieldGraph snapshot={snapshot} result={result} />;
}
