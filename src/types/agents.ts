export type AgentSlug =
  | "central_assistant"
  | "radar_agent"
  | "marketing_agent"
  | "analyst_agent"
  | "operations_agent";

export type AutonomyLevel = 1 | 2 | 3;

export type TaskStatus =
  | "pending"
  | "running"
  | "awaiting_approval"
  | "completed"
  | "failed"
  | "cancelled";

export type TaskPriority = "low" | "normal" | "high" | "critical";

export type WorkflowEventType =
  | "price_drop"
  | "high_score_offer"
  | "publication_error"
  | "top_product_performance"
  | "coupon_expired"
  | "integration_disconnected";

export type WorkflowActionType =
  | "analyze_offer"
  | "create_recommendation"
  | "prepare_product_draft"
  | "prepare_campaign_draft"
  | "diagnose_error"
  | "suggest_reprocess"
  | "flag_content_review"
  | "notify_admin";

export type ApprovalActionType =
  | "publish_external"
  | "send_message"
  | "create_product_from_offer"
  | "approve_smart_campaign"
  | "reprocess_publication"
  | "update_coupon_content"
  | "change_integration"
  | "extra_spend"
  | "irreversible_delete";

export type MemoryCategory =
  | "campaign_preference"
  | "priority_category"
  | "disclosure_rule"
  | "user_preference"
  | "operational_note";

export type MemoryVerificationStatus = "confirmed_user" | "system_observed" | "hypothesis";

export type RoutineSlot = "morning" | "daytime" | "evening" | "custom";

export interface AiAgentRow {
  id: string;
  user_id: string;
  slug: AgentSlug;
  name: string;
  role_title: string;
  description: string;
  allowed_tools: string[];
  default_model: string;
  is_active: boolean;
  max_retries: number;
  config: Record<string, unknown>;
  last_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiBudgetRow {
  id: string;
  user_id: string;
  autonomy_level: AutonomyLevel;
  global_pause: boolean;
  daily_limit_usd: number;
  monthly_limit_usd: number;
  pause_non_essential_on_limit: boolean;
  simple_task_model: string;
  complex_task_model: string;
  cache_ttl_minutes: number;
  allow_safe_auto_fixes: boolean;
  created_at: string;
  updated_at: string;
}

export interface AiAgentTaskRow {
  id: string;
  user_id: string;
  agent_id: string | null;
  agent_slug: AgentSlug;
  parent_task_id: string | null;
  conversation_id: string | null;
  product_id: string | null;
  campaign_id: string | null;
  title: string;
  task_type: string;
  dedup_key: string;
  input_payload: Record<string, unknown>;
  output_payload: Record<string, unknown>;
  priority: TaskPriority;
  status: TaskStatus;
  retry_count: number;
  max_retries: number;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiAgentRunRow {
  id: string;
  user_id: string;
  agent_id: string | null;
  task_id: string | null;
  agent_slug: AgentSlug;
  trigger_source: "chat" | "schedule" | "workflow" | "manual" | "coordinator";
  model_used: string;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
  cache_hit: boolean;
  prompt_injection_blocked: boolean;
  duration_ms: number;
  status: "running" | "completed" | "blocked" | "failed";
  summary: string | null;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
}

export interface AiAgentLogRow {
  id: string;
  user_id: string;
  agent_id: string | null;
  task_id: string | null;
  run_id: string | null;
  agent_slug: string;
  action_type: string;
  tool_name: string | null;
  decision: string;
  severity: "info" | "warning" | "error" | "security";
  details: Record<string, unknown>;
  created_at: string;
}

export interface AiAgentMemoryRow {
  id: string;
  user_id: string;
  memory_category: MemoryCategory;
  memory_key: string;
  memory_value: string;
  verification_status: MemoryVerificationStatus;
  source_agent: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AutomationWorkflowRow {
  id: string;
  user_id: string;
  slug: string;
  name: string;
  description: string;
  is_active: boolean;
  min_autonomy_level: AutonomyLevel;
  max_runs_per_day: number;
  dedup_window_minutes: number;
  last_triggered_at: string | null;
  created_at: string;
  updated_at: string;
  triggers?: AutomationTriggerRow[];
  actions?: AutomationActionRow[];
}

export interface AutomationTriggerRow {
  id: string;
  user_id: string;
  workflow_id: string;
  event_type: WorkflowEventType;
  conditions: Record<string, unknown>;
  created_at: string;
}

export interface AutomationActionRow {
  id: string;
  user_id: string;
  workflow_id: string;
  step_order: number;
  agent_slug: AgentSlug;
  action_type: WorkflowActionType;
  requires_approval: boolean;
  config: Record<string, unknown>;
  created_at: string;
}

export interface AutomationScheduleRow {
  id: string;
  user_id: string;
  slug: string;
  name: string;
  description: string;
  routine_slot: RoutineSlot;
  timezone: string;
  time_of_day: string;
  interval_minutes: number | null;
  is_active: boolean;
  config: Record<string, unknown>;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AutomationExecutionRow {
  id: string;
  user_id: string;
  workflow_id: string | null;
  schedule_id: string | null;
  execution_kind: "workflow" | "schedule";
  trigger_event: string;
  dedup_key: string | null;
  status:
    | "running"
    | "completed"
    | "skipped_paused"
    | "skipped_dedup"
    | "awaiting_approval"
    | "failed";
  summary: string;
  result_payload: Record<string, unknown>;
  error_message: string | null;
  duration_ms: number;
  started_at: string;
  finished_at: string | null;
}

export interface AiApprovalRow {
  id: string;
  user_id: string;
  agent_id: string | null;
  task_id: string | null;
  product_id: string | null;
  campaign_id: string | null;
  publication_job_id: string | null;
  agent_slug: string;
  action_type: ApprovalActionType;
  risk_level: "low" | "medium" | "high" | "critical";
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  status: "pending" | "approved" | "rejected" | "expired";
  decision_notes: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AiUsageEventRow {
  id: string;
  user_id: string;
  agent_id: string | null;
  run_id: string | null;
  agent_slug: string;
  operation_name: string;
  model: string;
  task_complexity: "simple" | "complex";
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
  cache_hit: boolean;
  blocked_by_budget: boolean;
  created_at: string;
}

export interface SmartCampaignRow {
  id: string;
  user_id: string;
  name: string;
  campaign_code: string;
  category: string | null;
  marketplace_id: string | null;
  objective: string;
  channels: string[];
  content_quantity: number;
  frequency: "once" | "daily" | "every_2_days" | "weekly";
  visual_identity: Record<string, unknown>;
  start_date: string | null;
  end_date: string | null;
  status:
    | "draft"
    | "pending_approval"
    | "approved"
    | "active"
    | "paused"
    | "completed"
    | "cancelled";
  created_by_agent: string | null;
  materials_summary: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface AiConversationRow {
  id: string;
  user_id: string;
  title: string;
  last_agent_slug: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface AiMessageRow {
  id: string;
  user_id: string;
  conversation_id: string;
  role: "user" | "assistant" | "system";
  agent_slug: string | null;
  content: string;
  structured_payload: Record<string, unknown>;
  created_at: string;
}

export interface StructuredAgentResponse {
  answer: string;
  routedAgents: AgentSlug[];
  facts: string[];
  estimates: string[];
  hypotheses: string[];
  limitations: string[];
  createdTasks: Array<{ id?: string; agentSlug: AgentSlug; title: string; status: TaskStatus }>;
  pendingApprovals: Array<{ id?: string; title: string; actionType: ApprovalActionType }>;
  recommendations: Array<{ title: string; priority: string; action: string }>;
  modelUsed: string;
  cacheHit: boolean;
  estimatedCostUsd: number;
}
