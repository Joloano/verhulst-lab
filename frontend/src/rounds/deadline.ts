const full = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeStyle: "short" });

/** Com o dia da semana e o ano, que mostram um engano na data. */
export const fullDate = (iso: string) => full.format(new Date(iso));

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function timeLeft(deadline: string): string {
  const left = new Date(deadline).getTime() - Date.now();
  if (left <= 0) return "já passou";
  if (left > DAY) {
    const days = Math.floor(left / DAY);
    return days === 1 ? "falta 1 dia" : `faltam ${days} dias`;
  }
  const hours = Math.ceil(left / HOUR);
  return hours === 1 ? "falta menos de 1 hora" : `faltam ${hours} horas`;
}
