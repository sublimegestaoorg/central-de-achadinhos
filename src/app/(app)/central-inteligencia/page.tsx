import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServerEnvStatus } from "@/lib/env.server";
import { loadUserBudgetAndUsage } from "@/lib/agents/specialists.server";
import { IntelligenceHub } from "@/components/intelligence-hub";
import type {
  AiAgentLogRow,
  AiAgentMemoryRow,
  AiAgentRow,
  AiAgentRunRow,
  AiAgentTaskRow,
  AiApprovalRow,
  AiBudgetRow,
  AiConversationRow,
  AiMessageRow,
  AiUsageEventRow,
  AutomationActionRow,
  AutomationExecutionRow,
  AutomationScheduleRow,
  AutomationTriggerRow,
  AutomationWorkflowRow,
  SmartCampaignRow,
} from "@/types/agents";

export const dynamic = "force-dynamic";

export default async function CentralInteligenciaPage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/login");

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Garante bootstrap idempotente dos 5 agentes, orçamento, rotinas e workflows padrão
  await supabase.rpc("ensure_phase6_workspace");

  const envStatus = getServerEnvStatus();

  const [
    agentsRes,
    budgetRowRes,
    usageSummary,
    tasksRes,
    runsRes,
    logsRes,
    memoryRes,
    workflowsRes,
    schedulesRes,
    executionsRes,
    approvalsRes,
    usageEventsRes,
    campaignsRes,
    conversationsRes,
    messagesRes,
    recommendationsRes,
  ] = await Promise.all([
    supabase.from("ai_agents").select("*").eq("user_id", user.id).order("created_at", { ascending: true }),
    supabase.from("ai_budgets").select("*").eq("user_id", user.id).maybeSingle(),
    loadUserBudgetAndUsage(supabase, user.id),
    supabase.from("ai_agent_tasks").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(40),
    supabase.from("ai_agent_runs").select("*").eq("user_id", user.id).order("started_at", { ascending: false }).limit(30),
    supabase.from("ai_agent_logs").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(40),
    supabase.from("ai_agent_memory").select("*").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(40),
    supabase
      .from("automation_workflows")
      .select("*, automation_triggers(*), automation_actions(*)")
      .eq("user_id", user.id)
      .order("created_at", { ascending: true }),
    supabase.from("automation_schedules").select("*").eq("user_id", user.id).order("created_at", { ascending: true }),
    supabase.from("automation_executions").select("*").eq("user_id", user.id).order("started_at", { ascending: false }).limit(30),
    supabase.from("ai_approvals").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(40),
    supabase.from("ai_usage_events").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(60),
    supabase.from("smart_campaigns").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(20),
    supabase.from("ai_conversations").select("*").eq("user_id", user.id).order("updated_at", { ascending: false }).limit(15),
    supabase.from("ai_messages").select("*").eq("user_id", user.id).order("created_at", { ascending: true }).limit(120),
    supabase
      .from("ai_recommendations")
      .select("id, agent_slug, title, description, suggested_action, priority, confidence_label, status, created_at")
      .eq("user_id", user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const fallbackBudget: AiBudgetRow = {
    id: "default",
    user_id: user.id,
    autonomy_level: 1,
    global_pause: false,
    daily_limit_usd: 0.5,
    monthly_limit_usd: 5.0,
    pause_non_essential_on_limit: true,
    simple_task_model: "gemini-2.5-flash-lite",
    complex_task_model: "gemini-2.5-flash",
    cache_ttl_minutes: 360,
    allow_safe_auto_fixes: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  type RawWf = AutomationWorkflowRow & {
    automation_triggers?: AutomationTriggerRow[];
    automation_actions?: AutomationActionRow[];
  };

  const normalizedWorkflows: AutomationWorkflowRow[] = ((workflowsRes.data ?? []) as unknown as RawWf[]).map(
    (wf) => ({
      ...wf,
      triggers: wf.automation_triggers ?? [],
      actions: wf.automation_actions ?? [],
    })
  );

  return (
    <IntelligenceHub
      agents={(agentsRes.data ?? []) as AiAgentRow[]}
      budget={(budgetRowRes.data as AiBudgetRow | null) ?? fallbackBudget}
      dailySpentUsd={usageSummary.dailySpentUsd}
      monthlySpentUsd={usageSummary.monthlySpentUsd}
      tasks={(tasksRes.data ?? []) as AiAgentTaskRow[]}
      runs={(runsRes.data ?? []) as AiAgentRunRow[]}
      logs={(logsRes.data ?? []) as AiAgentLogRow[]}
      memory={(memoryRes.data ?? []) as AiAgentMemoryRow[]}
      workflows={normalizedWorkflows}
      schedules={(schedulesRes.data ?? []) as AutomationScheduleRow[]}
      executions={(executionsRes.data ?? []) as AutomationExecutionRow[]}
      approvals={(approvalsRes.data ?? []) as AiApprovalRow[]}
      usageEvents={(usageEventsRes.data ?? []) as AiUsageEventRow[]}
      campaigns={(campaignsRes.data ?? []) as SmartCampaignRow[]}
      conversations={(conversationsRes.data ?? []) as AiConversationRow[]}
      messages={(messagesRes.data ?? []) as AiMessageRow[]}
      recommendations={(recommendationsRes.data ?? []) as Array<{
        id: string;
        agent_slug: string | null;
        title: string;
        description: string;
        suggested_action: string;
        priority: string;
        confidence_label?: string | null;
        status: string;
        created_at: string;
      }>}
      geminiConfigured={envStatus.configuredIntegrations.geminiAi}
    />
  );
}
