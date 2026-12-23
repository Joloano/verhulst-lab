/** Marca: a curva logística com sua assíntota. */
export function Brand({ size = 20 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold whitespace-nowrap">
      <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M1 3.5H19" stroke="currentColor" strokeDasharray="2 2" opacity="0.7" />
        <path d="M1 17C8.5 17 8 5 19 5" stroke="currentColor" strokeWidth="2.2" />
      </svg>
      Verhulst Lab
    </span>
  );
}
