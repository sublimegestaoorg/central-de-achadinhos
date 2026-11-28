export const APP_TIMEZONE = "America/Sao_Paulo";

/**
 * Converte um valor de `<input type="datetime-local">` interpretado no fuso
 * `America/Sao_Paulo` (-03:00 padrão Brasil) para ISO UTC persistível em TIMESTAMPTZ.
 */
export function parseSaoPauloDateTimeToIso(localDateTime: string): string | null {
  const trimmed = localDateTime.trim();
  if (!trimmed) return null;

  // Se já tem offset explícito ou Z, valida diretamente
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  // Formato padrão HTML datetime-local: YYYY-MM-DDTHH:mm (ou :ss)
  const normalized = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)
    ? `${trimmed}:00-03:00`
    : `${trimmed}-03:00`;

  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function formatSaoPauloDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIMEZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function computeNextRetryIso(attemptCount: number, nowMs = Date.now()): string {
  // Backoff exponencial controlado: 5 min, 15 min, 45 min
  const delayMinutes = Math.min(60, 5 * Math.pow(3, Math.max(0, attemptCount - 1)));
  return new Date(nowMs + delayMinutes * 60 * 1000).toISOString();
}
