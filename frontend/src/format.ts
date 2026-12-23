const plain = new Intl.NumberFormat("pt-BR", { maximumSignificantDigits: 5 });

/** Número curto para leitura; usa notação científica nos extremos. */
export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "indefinido";
  const size = Math.abs(value);
  if (size < 1e-9) return "0";
  if (size < 1e-3 || size >= 1e6) return value.toExponential(2).replace(".", ",");
  return plain.format(value);
}
