/** Cores para Plotly, canvas e PDF, que não leem variáveis CSS. Espelha `styles/tokens.css`. */
export const COLORS = {
  surface: "#FFFFFF",
  surfaceMuted: "#F1F2EE",
  border: "#DDE0DA",
  text: "#181B1A",
  muted: "#57605C",
  rk4: "#0F5C6E",
  euler: "#C2591A",
  analytic: "#181B1A",
  attempt: "#7A4FA3",
  /** A segunda função de um sistema. */
  second: "#C2591A",
  stable: "#1F7A4D",
  unstable: "#B42318",
  /** Parte do gráfico em que o modelo não vale. */
  invalid: "#EBEDE9",
} as const;

/** Do instante mais cedo ao mais tarde: um só tom, do claro ao escuro, legível também em cinza. */
export const INSTANTS = ["#4F9BAC", "#23758A", "#083E4B"] as const;

export const FONT_SANS = 'ui-sans-serif, system-ui, "Segoe UI", sans-serif';
export const FONT_MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';
