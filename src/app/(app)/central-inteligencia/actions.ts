"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validateMemoryWrite } from "@/lib/agents/security";
import { runMarketingSpecialist, recordAgentAuditLog } from "@/lib/agents/specialists.server";
import { runScheduledRoutines, dispatchWorkflowEvent } from "@/lib/agents/workflow-engine.server";
import type {
  AutonomyLevel,
  MemoryCategory,
  MemoryVerificationStatus,
  WorkflowActionType,
  WorkflowEventType,
} from "@/types/agents";

async function requireUser() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) throw new Error("Supabase não configurado.");
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error("Usuário não autenticado.");
  return { supabase, user };
}

export async function toggleGlobalAutomationPauseAction(pause: boolean) {
  const { supabase, user } = await requireUser();
  await supabase.rpc("ensure_phase6_workspace");

  const { error } = await supabase
    .from("ai_budgets")
    .update({ global_pause: pause })
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };

  await recordAgentAuditLog(supabase, {
    userId: user.id,
    agentSlug: "central_assistant",
    actionType: "global_pause_toggle",
    decision: pause
      ? "Administrador ativou PAUSAR TODAS AS AUTOMAÇÕES."
      : "Administrador retomou as automações configuradas.",
    severity: pause ? "warning" : "info",
    details: { global_pause: pause },
  });

  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function updateBudgetAndAutonomyAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  await supabase.rpc("ensure_phase6_workspace");

  const autonomyLevel = Number(formData.get("autonomy_level") ?? 1) as AutonomyLevel;
  const dailyLimitUsd = Math.max(0, Number(formData.get("daily_limit_usd") ?? 0.5));
  const monthlyLimitUsd = Math.max(0, Number(formData.get("monthly_limit_usd") ?? 5.0));
  const pauseOnLimit = formData.get("pause_non_essential_on_limit") === "on";
  const allowSafeAutoFixes = formData.get("allow_safe_auto_fixes") === "on";
  const simpleTaskModel = String(formData.get("simple_task_model") ?? "gemini-2.5-flash-lite").trim();
  const complexTaskModel = String(formData.get("complex_task_model") ?? "gemini-2.5-flash").trim();

  const safeLevel: AutonomyLevel =
    autonomyLevel === 2 ? 2 : autonomyLevel === 3 ? 3 : 1;

  const { error } = await supabase
    .from("ai_budgets")
    .update({
      autonomy_level: safeLevel,
      daily_limit_usd: dailyLimitUsd,
      monthly_limit_usd: monthlyLimitUsd,
      pause_non_essential_on_limit: pauseOnLimit,
      allow_safe_auto_fixes: allowSafeAutoFixes,
      simple_task_model: simpleTaskModel || "gemini-2.5-flash-lite",
      complex_task_model: complexTaskModel || "gemini-2.5-flash",
    })
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };

  await recordAgentAuditLog(supabase, {
    userId: user.id,
    agentSlug: "central_assistant",
    actionType: "update_autonomy_and_budget",
    decision: `Autonomia atualizada para Nível ${safeLevel}; limites US$ ${dailyLimitUsd}/dia e US$ ${monthlyLimitUsd}/mês.`,
    severity: "info",
  });

  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function decideAiApprovalAction(params: {
  approvalId: string;
  decision: "approved" | "rejected";
  notes?: string;
}) {
  const { supabase, user } = await requireUser();

  const { data: approval } = await supabase
    .from("ai_approvals")
    .select("*")
    .eq("id", params.approvalId)
    .eq("user_id", user.id)
    .single();

  if (!approval) return { ok: false, error: "Aprovação não encontrada." };

  const { error } = await supabase
    .from("ai_approvals")
    .update({
      status: params.decision,
      decision_notes: params.notes?.trim() || null,
      decided_at: new Date().toISOString(),
    })
    .eq("id", params.approvalId)
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };

  // Se for campanha inteligente, atualiza status (nunca publica externamente automaticamente!)
  if (approval.campaign_id) {
    await supabase
      .from("smart_campaigns")
      .update({ status: params.decision === "approved" ? "approved" : "cancelled" })
      .eq("id", approval.campaign_id)
      .eq("user_id", user.id);
    await supabase
      .from("smart_campaign_products")
      .update({ status: params.decision === "approved" ? "approved" : "rejected" })
      .eq("campaign_id", approval.campaign_id)
      .eq("user_id", user.id);
  }

  await recordAgentAuditLog(supabase, {
    userId: user.id,
    agentSlug: "central_assistant",
    actionType: "human_approval_decision",
    decision: `Aprovação "${approval.title}" marcada como ${params.decision} pelo administrador.`,
    severity: "info",
    details: { approval_id: approval.id, action_type: approval.action_type },
  });

  revalidatePath("/central-inteligencia");
  revalidatePath("/aprovacao");
  return { ok: true };
}

export async function toggleScheduleAction(scheduleId: string, isActive: boolean) {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("automation_schedules")
    .update({ is_active: isActive })
    .eq("id", scheduleId)
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function updateScheduleTimeAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const scheduleId = String(formData.get("schedule_id") ?? "");
  const timeOfDay = String(formData.get("time_of_day") ?? "08:00").trim();
  const intervalRaw = formData.get("interval_minutes");
  const intervalMinutes =
    intervalRaw && String(intervalRaw).trim() !== "" ? Number(intervalRaw) : null;

  const { error } = await supabase
    .from("automation_schedules")
    .update({
      time_of_day: /^\d{2}:\d{2}$/.test(timeOfDay) ? timeOfDay : "08:00",
      interval_minutes:
        intervalMinutes && intervalMinutes >= 30 && intervalMinutes <= 1440
          ? intervalMinutes
          : null,
    })
    .eq("id", scheduleId)
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function runScheduleManuallyAction(scheduleId: string) {
  const { supabase, user } = await requireUser();
  const result = await runScheduledRoutines({
    userId: user.id,
    scheduleId,
    isManual: true,
    supabaseOverride: supabase,
  });
  revalidatePath("/central-inteligencia");
  return result;
}

export async function createWorkflowAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const eventType = String(formData.get("event_type") ?? "price_drop") as WorkflowEventType;
  const actionType = String(formData.get("action_type") ?? "create_recommendation") as WorkflowActionType;
  const agentSlug = String(formData.get("agent_slug") ?? "radar_agent") as
    | "radar_agent"
    | "marketing_agent"
    | "analyst_agent"
    | "operations_agent";
  const minAutonomy = Number(formData.get("min_autonomy_level") ?? 1) as AutonomyLevel;

  if (!name) return { ok: false, error: "Informe um nome para o workflow." };

  const slug = `wf_custom_${Date.now().toString(36)}`;
  const { data: wf, error } = await supabase
    .from("automation_workflows")
    .insert({
      user_id: user.id,
      slug,
      name,
      description,
      is_active: true,
      min_autonomy_level: minAutonomy === 2 ? 2 : minAutonomy === 3 ? 3 : 1,
    })
    .select("id")
    .single();

  if (error || !wf) return { ok: false, error: error?.message ?? "Erro ao criar workflow." };

  await Promise.all([
    supabase.from("automation_triggers").insert({
      user_id: user.id,
      workflow_id: wf.id,
      event_type: eventType,
      conditions: {},
    }),
    supabase.from("automation_actions").insert({
      user_id: user.id,
      workflow_id: wf.id,
      step_order: 1,
      agent_slug: agentSlug,
      action_type: actionType,
      requires_approval: true,
    }),
  ]);

  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function toggleWorkflowAction(workflowId: string, isActive: boolean) {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("automation_workflows")
    .update({ is_active: isActive })
    .eq("id", workflowId)
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function deleteWorkflowAction(workflowId: string) {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("automation_workflows")
    .delete()
    .eq("id", workflowId)
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function triggerWorkflowTestAction(eventType: WorkflowEventType) {
  const { supabase, user } = await requireUser();
  const res = await dispatchWorkflowEvent(supabase, {
    userId: user.id,
    eventType,
    entityId: `manual_check_${Date.now().toString(36)}`,
    payload: {
      source: "manual_trigger",
      drop_percent: 12,
      score: 92,
      clicks: 25,
    },
  });
  revalidatePath("/central-inteligencia");
  return res;
}

export async function createSmartCampaignAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim() || undefined;
  const maxPriceRaw = String(formData.get("max_price") ?? "").trim();
  const maxPrice = maxPriceRaw ? Number(maxPriceRaw) : undefined;
  const quantity = Math.min(10, Math.max(1, Number(formData.get("content_quantity") ?? 5)));

  if (!name) return { ok: false, error: "Informe o nome da campanha." };

  const res = await runMarketingSpecialist(supabase, {
    userId: user.id,
    campaignName: name,
    category,
    maxPrice: maxPrice && Number.isFinite(maxPrice) ? maxPrice : undefined,
    quantity,
    autonomyLevel: 2,
    createDraftCampaign: true,
  });

  revalidatePath("/central-inteligencia");
  return { ok: true, headline: res.headline, facts: res.facts };
}

export async function upsertAgentMemoryAction(formData: FormData) {
  const { supabase, user } = await requireUser();
  const category = String(formData.get("memory_category") ?? "user_preference") as MemoryCategory;
  const key = String(formData.get("memory_key") ?? "").trim();
  const value = String(formData.get("memory_value") ?? "").trim();
  const status = String(
    formData.get("verification_status") ?? "confirmed_user"
  ) as MemoryVerificationStatus;

  if (!key || !value) return { ok: false, error: "Preencha chave e valor da memória." };

  const guard = validateMemoryWrite({
    writtenBy: "user",
    requestedStatus: status,
  });

  const { error } = await supabase.from("ai_agent_memory").upsert(
    {
      user_id: user.id,
      memory_category: category,
      memory_key: key,
      memory_value: value,
      verification_status: guard.enforcedStatus,
      source_agent: "user",
      is_active: true,
    },
    { onConflict: "user_id,memory_category,memory_key" }
  );

  if (error) return { ok: false, error: error.message };
  revalidatePath("/central-inteligencia");
  return { ok: true };
}

export async function deleteAgentMemoryAction(memoryId: string) {
  const { supabase, user } = await requireUser();
  const { error } = await supabase
    .from("ai_agent_memory")
    .delete()
    .eq("id", memoryId)
    .eq("user_id", user.id);

  if (error) return { ok: false, error: error.message };
  revalidatePath("/central-inteligencia");
  return { ok: true };
}
