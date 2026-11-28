import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import {
  loadUserBudgetAndUsage,
  recordAgentAuditLog,
  runAnalystSpecialist,
  runOperationsSpecialist,
  runRadarSpecialist,
} from "@/lib/agents/specialists.server";
import {
  buildWorkflowDedupKey,
  getSaoPauloClock,
  isScheduleDueInSaoPaulo,
  matchesWorkflowTriggerConditions,
} from "@/lib/agents/workflow-engine";
import type {
  AutomationActionRow,
  AutomationScheduleRow,
  AutomationTriggerRow,
  AutomationWorkflowRow,
  WorkflowEventType,
} from "@/types/agents";

export interface RoutineExecutionSummary {
  ok: boolean;
  executedCount: number;
  skippedPaused: number;
  results: Array<{
    scheduleId: string;
    slug: string;
    status: string;
    summary: string;
  }>;
}

export async function runRoutineForUser(
  supabase: SupabaseClient,
  params: {
    userId: string;
    schedule: AutomationScheduleRow;
    isManual?: boolean;
  }
): Promise<{ status: string; summary: string }> {
  const startedAt = Date.now();
  const { budget } = await loadUserBudgetAndUsage(supabase, params.userId);

  // Respeitar PAUSAR TODAS AS AUTOMAÇÕES para execuções agendadas (manual informa o estado mas pode ser bloqueado se pausado)
  if (budget.global_pause && !params.isManual) {
    const summary = "Rotina ignorada: todas as automações estão pausadas globalmente.";
    await supabase.from("automation_executions").insert({
      user_id: params.userId,
      schedule_id: params.schedule.id,
      execution_kind: "schedule",
      trigger_event: params.schedule.slug,
      status: "skipped_paused",
      summary,
      duration_ms: Date.now() - startedAt,
      finished_at: new Date().toISOString(),
    });
    return { status: "skipped_paused", summary };
  }

  const sp = getSaoPauloClock();
  const summaries: string[] = [];

  try {
    if (params.schedule.routine_slot === "morning") {
      const radar = await runRadarSpecialist(supabase, {
        userId: params.userId,
        minScore: Number(params.schedule.config?.min_score ?? 70),
      });
      const ops = await runOperationsSpecialist(supabase, {
        userId: params.userId,
        autonomyLevel: budget.autonomy_level,
        allowSafeAutoFixes: budget.allow_safe_auto_fixes,
      });
      summaries.push(radar.headline, ops.headline);
    } else if (params.schedule.routine_slot === "daytime") {
      const radar = await runRadarSpecialist(supabase, { userId: params.userId });
      const ops = await runOperationsSpecialist(supabase, {
        userId: params.userId,
        autonomyLevel: budget.autonomy_level,
        allowSafeAutoFixes: budget.allow_safe_auto_fixes,
      });
      summaries.push(radar.headline, ops.headline);
    } else {
      const analyst = await runAnalystSpecialist(supabase, {
        userId: params.userId,
        period: "daily",
      });
      const ops = await runOperationsSpecialist(supabase, {
        userId: params.userId,
        autonomyLevel: budget.autonomy_level,
        allowSafeAutoFixes: budget.allow_safe_auto_fixes,
      });
      summaries.push(analyst.headline, ops.headline);
    }

    const finalSummary = `[${sp.dateStr} ${sp.hhmm} BRT] ${summaries.join(" | ")}`;

    await Promise.all([
      supabase
        .from("automation_schedules")
        .update({ last_run_at: new Date().toISOString() })
        .eq("id", params.schedule.id)
        .eq("user_id", params.userId),
      supabase.from("automation_executions").insert({
        user_id: params.userId,
        schedule_id: params.schedule.id,
        execution_kind: "schedule",
        trigger_event: params.schedule.slug,
        status: "completed",
        summary: finalSummary,
        result_payload: { summaries, manual: Boolean(params.isManual), sp_clock: sp },
        duration_ms: Math.max(1, Date.now() - startedAt),
        finished_at: new Date().toISOString(),
      }),
      recordAgentAuditLog(supabase, {
        userId: params.userId,
        agentSlug: "central_assistant",
        actionType: "schedule_execution",
        toolName: "consolidate_report",
        decision: finalSummary,
        severity: "info",
        details: { schedule_slug: params.schedule.slug, manual: Boolean(params.isManual) },
      }),
    ]);

    return { status: "completed", summary: finalSummary };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "Erro inesperado na rotina.";
    await supabase.from("automation_executions").insert({
      user_id: params.userId,
      schedule_id: params.schedule.id,
      execution_kind: "schedule",
      trigger_event: params.schedule.slug,
      status: "failed",
      summary: `Falha na rotina ${params.schedule.name}`,
      error_message: errMsg,
      duration_ms: Math.max(1, Date.now() - startedAt),
      finished_at: new Date().toISOString(),
    });
    return { status: "failed", summary: errMsg };
  }
}

export async function runScheduledRoutines(params: {
  userId?: string;
  scheduleId?: string;
  isManual?: boolean;
  supabaseOverride?: SupabaseClient;
}): Promise<RoutineExecutionSummary> {
  const supabase = params.supabaseOverride ?? createSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      executedCount: 0,
      skippedPaused: 0,
      results: [
        {
          scheduleId: "none",
          slug: "none",
          status: "failed",
          summary: "SUPABASE_SERVICE_ROLE_KEY não configurada para execução agendada.",
        },
      ],
    };
  }

  let query = supabase.from("automation_schedules").select("*");
  if (params.userId) query = query.eq("user_id", params.userId);
  if (params.scheduleId) query = query.eq("id", params.scheduleId);

  const { data } = await query;
  const schedules = (data ?? []) as AutomationScheduleRow[];

  const results: RoutineExecutionSummary["results"] = [];
  let executedCount = 0;
  let skippedPaused = 0;

  for (const sched of schedules) {
    const due =
      params.isManual ||
      isScheduleDueInSaoPaulo({
        isActive: sched.is_active,
        timeOfDay: sched.time_of_day,
        intervalMinutes: sched.interval_minutes,
        lastRunAt: sched.last_run_at,
      });

    if (!due) continue;

    const res = await runRoutineForUser(supabase, {
      userId: sched.user_id,
      schedule: sched,
      isManual: params.isManual,
    });
    if (res.status === "completed") executedCount += 1;
    if (res.status === "skipped_paused") skippedPaused += 1;
    results.push({
      scheduleId: sched.id,
      slug: sched.slug,
      status: res.status,
      summary: res.summary,
    });
  }

  return { ok: true, executedCount, skippedPaused, results };
}

/**
 * Motor de Workflows orientados a eventos.
 * Garante deduplicação, pausa global, nível de autonomia e aprovação humana obrigatória.
 */
export async function dispatchWorkflowEvent(
  supabase: SupabaseClient,
  params: {
    userId: string;
    eventType: WorkflowEventType;
    entityId?: string | null;
    payload: Record<string, unknown>;
  }
): Promise<{
  ok: boolean;
  triggered: number;
  skippedPaused: number;
  skippedDedup: number;
  executions: Array<{ workflowName: string; status: string; summary: string }>;
}> {
  const { budget } = await loadUserBudgetAndUsage(supabase, params.userId);

  if (budget.global_pause) {
    await supabase.from("automation_executions").insert({
      user_id: params.userId,
      execution_kind: "workflow",
      trigger_event: params.eventType,
      status: "skipped_paused",
      summary: `Evento "${params.eventType}" ignorado: automações pausadas globalmente.`,
      finished_at: new Date().toISOString(),
    });
    return {
      ok: true,
      triggered: 0,
      skippedPaused: 1,
      skippedDedup: 0,
      executions: [
        {
          workflowName: "Pausa Global",
          status: "skipped_paused",
          summary: "Todas as automações estão pausadas globalmente.",
        },
      ],
    };
  }

  const { data: workflowsData } = await supabase
    .from("automation_workflows")
    .select("*, automation_triggers(*), automation_actions(*)")
    .eq("user_id", params.userId)
    .eq("is_active", true);

  type RawWorkflow = AutomationWorkflowRow & {
    automation_triggers: AutomationTriggerRow[];
    automation_actions: AutomationActionRow[];
  };

  const workflows = (workflowsData ?? []) as unknown as RawWorkflow[];
  const executions: Array<{ workflowName: string; status: string; summary: string }> = [];
  let triggered = 0;
  let skippedDedup = 0;

  for (const wf of workflows) {
    const matchingTrigger = (wf.automation_triggers ?? []).find(
      (t) =>
        t.event_type === params.eventType &&
        matchesWorkflowTriggerConditions({
          eventType: params.eventType,
          conditions: t.conditions ?? {},
          payload: params.payload,
        })
    );

    if (!matchingTrigger) continue;

    const dedupKey = buildWorkflowDedupKey({
      workflowId: wf.id,
      eventType: params.eventType,
      entityId: params.entityId,
      windowMinutes: wf.dedup_window_minutes,
    });

    const { data: existingExec } = await supabase
      .from("automation_executions")
      .select("id")
      .eq("user_id", params.userId)
      .eq("dedup_key", dedupKey)
      .limit(1)
      .maybeSingle();

    if (existingExec) {
      skippedDedup += 1;
      executions.push({
        workflowName: wf.name,
        status: "skipped_dedup",
        summary: `Execução duplicada evitada na janela de ${wf.dedup_window_minutes} min.`,
      });
      continue;
    }

    const startedAt = Date.now();
    const sortedActions = [...(wf.automation_actions ?? [])].sort(
      (a, b) => a.step_order - b.step_order
    );

    const stepSummaries: string[] = [];
    let awaitingApproval = false;

    for (const action of sortedActions) {
      // Se autonomia insuficiente ou ação exige aprovação humana -> cria item em ai_approvals
      const needsHumanGate =
        action.requires_approval || budget.autonomy_level < wf.min_autonomy_level;

      if (action.action_type === "prepare_product_draft" || action.action_type === "prepare_campaign_draft") {
        awaitingApproval = true;
        await supabase.from("ai_approvals").insert({
          user_id: params.userId,
          agent_slug: action.agent_slug,
          action_type:
            action.action_type === "prepare_product_draft"
              ? "create_product_from_offer"
              : "approve_smart_campaign",
          risk_level: "medium",
          title: `[Workflow] ${wf.name}`,
          summary: `Evento "${params.eventType}" disparou preparação de material pelo ${action.agent_slug}. Aguardando aprovação humana.`,
          payload: { workflow_id: wf.id, event_type: params.eventType, ...params.payload },
          status: "pending",
        });
        stepSummaries.push(
          `${action.agent_slug} encaminhou proposta "${action.action_type}" para Aprovações Pendentes.`
        );
      } else if (action.action_type === "suggest_reprocess" || action.action_type === "flag_content_review") {
        awaitingApproval = awaitingApproval || needsHumanGate;
        await supabase.from("ai_approvals").insert({
          user_id: params.userId,
          agent_slug: action.agent_slug,
          action_type:
            action.action_type === "suggest_reprocess"
              ? "reprocess_publication"
              : "update_coupon_content",
          risk_level: "medium",
          title: `[Workflow] ${wf.name}`,
          summary: `Ação sugerida (${action.action_type}) a partir do evento "${params.eventType}". Nenhuma ação externa foi disparada.`,
          payload: { workflow_id: wf.id, event_type: params.eventType, ...params.payload },
          status: "pending",
        });
        stepSummaries.push(`${action.agent_slug} registrou solicitação de revisão humana.`);
      } else {
        // Ações de análise/recomendação seguras (somente leitura/sugestão)
        await supabase.from("ai_recommendations").insert({
          user_id: params.userId,
          agent_slug: action.agent_slug,
          recommendation_type:
            params.eventType === "price_drop"
              ? "monitor_price_drop"
              : params.eventType === "coupon_expired"
              ? "coupon_review"
              : params.eventType === "publication_error"
              ? "operations_alert"
              : "radar_opportunity",
          title: `[Workflow] ${wf.name}`,
          description: `Evento "${params.eventType}" processado com dados: ${JSON.stringify(params.payload).slice(0, 220)}`,
          suggested_action: `Revisar recomendação gerada pela etapa "${action.action_type}".`,
          priority: params.eventType === "publication_error" ? "high" : "normal",
          confidence_label: "fact",
          status: "pending",
        });
        stepSummaries.push(`${action.agent_slug} executou análise "${action.action_type}" e criou recomendação.`);
      }
    }

    const finalStatus = awaitingApproval ? "awaiting_approval" : "completed";
    const summary = stepSummaries.join(" ") || `Workflow "${wf.name}" processado.`;

    await Promise.all([
      supabase
        .from("automation_workflows")
        .update({ last_triggered_at: new Date().toISOString() })
        .eq("id", wf.id)
        .eq("user_id", params.userId),
      supabase.from("automation_executions").insert({
        user_id: params.userId,
        workflow_id: wf.id,
        execution_kind: "workflow",
        trigger_event: params.eventType,
        dedup_key: dedupKey,
        status: finalStatus,
        summary,
        result_payload: { payload: params.payload, steps: stepSummaries },
        duration_ms: Math.max(1, Date.now() - startedAt),
        finished_at: new Date().toISOString(),
      }),
      recordAgentAuditLog(supabase, {
        userId: params.userId,
        agentSlug: "central_assistant",
        actionType: "workflow_triggered",
        toolName: "dispatch_agent_task",
        decision: summary,
        severity: "info",
        details: { workflow_id: wf.id, event_type: params.eventType, status: finalStatus },
      }),
    ]);

    triggered += 1;
    executions.push({ workflowName: wf.name, status: finalStatus, summary });
  }

  return { ok: true, triggered, skippedPaused: 0, skippedDedup, executions };
}
