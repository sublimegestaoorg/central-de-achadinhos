import type { WorkflowEventType } from "@/types/agents";

export interface SaoPauloClock {
  dateStr: string; // YYYY-MM-DD
  hour: number;
  minute: number;
  hhmm: string;
}

/**
 * Resolve data e horário atual no fuso oficial America/Sao_Paulo.
 */
export function getSaoPauloClock(now: Date = new Date()): SaoPauloClock {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = Number(get("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(get("minute"));
  const hhmm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;

  return {
    dateStr: `${year}-${month}-${day}`,
    hour,
    minute,
    hhmm,
  };
}

/**
 * Avalia se uma rotina agendada (Manhã, Durante o Dia, Final do Dia) deve ser executada agora.
 */
export function isScheduleDueInSaoPaulo(params: {
  isActive: boolean;
  timeOfDay: string; // "08:00"
  intervalMinutes: number | null;
  lastRunAt: string | null;
  now?: Date;
}): boolean {
  if (!params.isActive) return false;
  const now = params.now ?? new Date();
  const sp = getSaoPauloClock(now);

  // Se possui intervalo recorrente (ex.: rotina Durante o Dia a cada 240 min)
  if (params.intervalMinutes && params.intervalMinutes > 0) {
    // Evita rodar de madrugada entre 23h e 06h para economizar recursos
    if (sp.hour < 6 || sp.hour >= 23) return false;
    if (!params.lastRunAt) return true;
    const elapsedMin = (now.getTime() - new Date(params.lastRunAt).getTime()) / 60_000;
    return elapsedMin >= params.intervalMinutes;
  }

  // Rotina com horário fixo (Manhã / Final do Dia): executa uma vez por dia na janela do horário
  const [targetHourStr] = params.timeOfDay.split(":");
  const targetHour = Number(targetHourStr ?? 8);
  if (sp.hour !== targetHour) return false;

  if (params.lastRunAt) {
    const lastSp = getSaoPauloClock(new Date(params.lastRunAt));
    if (lastSp.dateStr === sp.dateStr) return false; // já executou hoje em America/Sao_Paulo
  }

  return true;
}

/**
 * Avalia condições de um trigger de workflow orientado a eventos.
 */
export function matchesWorkflowTriggerConditions(params: {
  eventType: WorkflowEventType;
  conditions: Record<string, unknown>;
  payload: Record<string, unknown>;
}): boolean {
  const { eventType, conditions, payload } = params;

  if (eventType === "price_drop") {
    const minDrop = Number(conditions.min_drop_percent ?? 0);
    const actualDrop = Number(payload.drop_percent ?? 0);
    return actualDrop >= minDrop;
  }

  if (eventType === "high_score_offer") {
    const minScore = Number(conditions.min_score ?? 90);
    const actualScore = Number(payload.score ?? 0);
    return actualScore >= minScore;
  }

  if (eventType === "top_product_performance") {
    const minClicks = Number(conditions.min_clicks ?? 10);
    const actualClicks = Number(payload.clicks ?? 0);
    const actualSales = Number(payload.sales ?? 0);
    return actualClicks >= minClicks || actualSales >= 1;
  }

  // publication_error, coupon_expired, integration_disconnected disparam diretamente
  return true;
}

export function buildWorkflowDedupKey(params: {
  workflowId: string;
  eventType: WorkflowEventType;
  entityId?: string | null;
  windowMinutes: number;
  now?: Date;
}): string {
  const nowMs = (params.now ?? new Date()).getTime();
  const bucket = Math.floor(nowMs / (Math.max(5, params.windowMinutes) * 60_000));
  const entity = (params.entityId ?? "global").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  return `wf:${params.workflowId}:${params.eventType}:${entity}:${bucket}`;
}
