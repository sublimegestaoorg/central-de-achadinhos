-- ============================================================================
-- Migration 008 (Fase 6): Automação Inteligente e Agentes de IA
-- Estruturas novas e atualizadas (14 obrigatórias + chat e campanhas inteligentes):
--   1. ai_agents
--   2. ai_agent_tasks
--   3. ai_agent_runs
--   4. ai_agent_logs
--   5. ai_agent_memory
--   6. automation_workflows
--   7. automation_triggers
--   8. automation_actions
--   9. automation_schedules
--  10. automation_executions
--  11. ai_approvals
--  12. ai_budgets
--  13. ai_usage_events
--  14. ai_recommendations (atualizada mantendo retrocompatibilidade)
--  + ai_conversations, ai_messages, smart_campaigns, smart_campaign_products
-- Totalmente aditiva e retrocompatível com Fases 1, 2, 3, 4 e 5.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. ai_agents (catálogo de agentes especializados por usuário)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL CHECK (
    slug IN (
      'central_assistant',
      'radar_agent',
      'marketing_agent',
      'analyst_agent',
      'operations_agent'
    )
  ),
  name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  allowed_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
  default_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  max_retries INTEGER NOT NULL DEFAULT 2 CHECK (max_retries >= 0 AND max_retries <= 5),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ai_agents_user_slug UNIQUE (user_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_ai_agents_user_active
  ON public.ai_agents (user_id, is_active);

DROP TRIGGER IF EXISTS trg_ai_agents_updated_at ON public.ai_agents;
CREATE TRIGGER trg_ai_agents_updated_at
  BEFORE UPDATE ON public.ai_agents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. ai_budgets (autonomia, pausa global e controle de custos de IA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_budgets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  autonomy_level SMALLINT NOT NULL DEFAULT 1 CHECK (autonomy_level IN (1, 2, 3)),
  global_pause BOOLEAN NOT NULL DEFAULT FALSE,
  daily_limit_usd NUMERIC(10, 4) NOT NULL DEFAULT 0.5000 CHECK (daily_limit_usd >= 0),
  monthly_limit_usd NUMERIC(10, 4) NOT NULL DEFAULT 5.0000 CHECK (monthly_limit_usd >= 0),
  pause_non_essential_on_limit BOOLEAN NOT NULL DEFAULT TRUE,
  simple_task_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash-lite',
  complex_task_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
  cache_ttl_minutes INTEGER NOT NULL DEFAULT 360 CHECK (cache_ttl_minutes >= 5 AND cache_ttl_minutes <= 1440),
  allow_safe_auto_fixes BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_ai_budgets_updated_at ON public.ai_budgets;
CREATE TRIGGER trg_ai_budgets_updated_at
  BEFORE UPDATE ON public.ai_budgets
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. smart_campaigns e smart_campaign_products (Campanhas Inteligentes)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.smart_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  campaign_code TEXT NOT NULL,
  category TEXT,
  marketplace_id UUID REFERENCES public.marketplaces(id) ON DELETE SET NULL,
  objective TEXT NOT NULL DEFAULT '',
  channels JSONB NOT NULL DEFAULT '["instagram_feed","instagram_stories","whatsapp_group"]'::jsonb,
  content_quantity INTEGER NOT NULL DEFAULT 5 CHECK (content_quantity >= 1 AND content_quantity <= 30),
  frequency TEXT NOT NULL DEFAULT 'daily'
    CHECK (frequency IN ('once', 'daily', 'every_2_days', 'weekly')),
  visual_identity JSONB NOT NULL DEFAULT '{}'::jsonb,
  start_date DATE,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'active', 'paused', 'completed', 'cancelled')),
  created_by_agent TEXT,
  materials_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_smart_campaigns_user_code UNIQUE (user_id, campaign_code)
);

CREATE INDEX IF NOT EXISTS idx_smart_campaigns_user_status
  ON public.smart_campaigns (user_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_smart_campaigns_updated_at ON public.smart_campaigns;
CREATE TRIGGER trg_smart_campaigns_updated_at
  BEFORE UPDATE ON public.smart_campaigns
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.smart_campaign_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES public.smart_campaigns(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 1,
  draft_caption TEXT,
  draft_stories TEXT,
  draft_whatsapp TEXT,
  art_spec JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'prepared'
    CHECK (status IN ('prepared', 'pending_approval', 'approved', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_smart_campaign_product UNIQUE (campaign_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_smart_campaign_products_campaign
  ON public.smart_campaign_products (campaign_id, position);

-- ----------------------------------------------------------------------------
-- 4. ai_conversations e ai_messages (Chat da Central de Inteligência)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT 'Nova conversa',
  last_agent_slug TEXT DEFAULT 'central_assistant',
  is_archived BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_user_updated
  ON public.ai_conversations (user_id, updated_at DESC);

DROP TRIGGER IF EXISTS trg_ai_conversations_updated_at ON public.ai_conversations;
CREATE TRIGGER trg_ai_conversations_updated_at
  BEFORE UPDATE ON public.ai_conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.ai_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id UUID NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  agent_slug TEXT,
  content TEXT NOT NULL,
  structured_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation
  ON public.ai_messages (conversation_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 5. ai_agent_tasks (fila de tarefas com prevenção de duplicidade)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_agent_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  agent_slug TEXT NOT NULL CHECK (
    agent_slug IN (
      'central_assistant',
      'radar_agent',
      'marketing_agent',
      'analyst_agent',
      'operations_agent'
    )
  ),
  parent_task_id UUID REFERENCES public.ai_agent_tasks(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  campaign_id UUID REFERENCES public.smart_campaigns(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  task_type TEXT NOT NULL,
  dedup_key TEXT NOT NULL,
  input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  output_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'critical')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'awaiting_approval', 'completed', 'failed', 'cancelled')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  max_retries INTEGER NOT NULL DEFAULT 2 CHECK (max_retries >= 0 AND max_retries <= 5),
  error_message TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Previne tarefas duplicadas ativas (pending / running / awaiting_approval)
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_agent_tasks_active_dedup
  ON public.ai_agent_tasks (user_id, dedup_key)
  WHERE status IN ('pending', 'running', 'awaiting_approval');

CREATE INDEX IF NOT EXISTS idx_ai_agent_tasks_user_status
  ON public.ai_agent_tasks (user_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_ai_agent_tasks_updated_at ON public.ai_agent_tasks;
CREATE TRIGGER trg_ai_agent_tasks_updated_at
  BEFORE UPDATE ON public.ai_agent_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. ai_agent_runs (execuções individuais de agentes)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_agent_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  task_id UUID REFERENCES public.ai_agent_tasks(id) ON DELETE SET NULL,
  agent_slug TEXT NOT NULL,
  trigger_source TEXT NOT NULL DEFAULT 'chat'
    CHECK (trigger_source IN ('chat', 'schedule', 'workflow', 'manual', 'coordinator')),
  model_used TEXT NOT NULL DEFAULT 'deterministic',
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  prompt_injection_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'blocked', 'failed')),
  summary TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_runs_user_started
  ON public.ai_agent_runs (user_id, started_at DESC);

-- ----------------------------------------------------------------------------
-- 7. ai_agent_logs (trilha de auditoria de decisões e ferramentas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_agent_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  task_id UUID REFERENCES public.ai_agent_tasks(id) ON DELETE SET NULL,
  run_id UUID REFERENCES public.ai_agent_runs(id) ON DELETE SET NULL,
  agent_slug TEXT NOT NULL,
  action_type TEXT NOT NULL,
  tool_name TEXT,
  decision TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info'
    CHECK (severity IN ('info', 'warning', 'error', 'security')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_logs_user_created
  ON public.ai_agent_logs (user_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 8. ai_agent_memory (memória operacional auditável sem promover hipóteses)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_agent_memory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  memory_category TEXT NOT NULL CHECK (
    memory_category IN (
      'campaign_preference',
      'priority_category',
      'disclosure_rule',
      'user_preference',
      'operational_note'
    )
  ),
  memory_key TEXT NOT NULL,
  memory_value TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'confirmed_user'
    CHECK (verification_status IN ('confirmed_user', 'system_observed', 'hypothesis')),
  source_agent TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ai_agent_memory_user_cat_key UNIQUE (user_id, memory_category, memory_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_agent_memory_user_active
  ON public.ai_agent_memory (user_id, is_active, memory_category);

DROP TRIGGER IF EXISTS trg_ai_agent_memory_updated_at ON public.ai_agent_memory;
CREATE TRIGGER trg_ai_agent_memory_updated_at
  BEFORE UPDATE ON public.ai_agent_memory
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. automation_workflows, automation_triggers e automation_actions
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automation_workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  min_autonomy_level SMALLINT NOT NULL DEFAULT 1 CHECK (min_autonomy_level IN (1, 2, 3)),
  max_runs_per_day INTEGER NOT NULL DEFAULT 20 CHECK (max_runs_per_day >= 1 AND max_runs_per_day <= 200),
  dedup_window_minutes INTEGER NOT NULL DEFAULT 60 CHECK (dedup_window_minutes >= 5 AND dedup_window_minutes <= 1440),
  last_triggered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_automation_workflows_user_slug UNIQUE (user_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_automation_workflows_user_active
  ON public.automation_workflows (user_id, is_active);

DROP TRIGGER IF EXISTS trg_automation_workflows_updated_at ON public.automation_workflows;
CREATE TRIGGER trg_automation_workflows_updated_at
  BEFORE UPDATE ON public.automation_workflows
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.automation_triggers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workflow_id UUID NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'price_drop',
      'high_score_offer',
      'publication_error',
      'top_product_performance',
      'coupon_expired',
      'integration_disconnected'
    )
  ),
  conditions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_triggers_workflow
  ON public.automation_triggers (workflow_id);
CREATE INDEX IF NOT EXISTS idx_automation_triggers_event
  ON public.automation_triggers (user_id, event_type);

CREATE TABLE IF NOT EXISTS public.automation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workflow_id UUID NOT NULL REFERENCES public.automation_workflows(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL DEFAULT 1 CHECK (step_order >= 1),
  agent_slug TEXT NOT NULL CHECK (
    agent_slug IN (
      'central_assistant',
      'radar_agent',
      'marketing_agent',
      'analyst_agent',
      'operations_agent'
    )
  ),
  -- Nenhuma ação de workflow publica externamente de forma automática
  action_type TEXT NOT NULL CHECK (
    action_type IN (
      'analyze_offer',
      'create_recommendation',
      'prepare_product_draft',
      'prepare_campaign_draft',
      'diagnose_error',
      'suggest_reprocess',
      'flag_content_review',
      'notify_admin'
    )
  ),
  requires_approval BOOLEAN NOT NULL DEFAULT TRUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_automation_actions_workflow
  ON public.automation_actions (workflow_id, step_order);

-- ----------------------------------------------------------------------------
-- 10. automation_schedules (rotinas em America/Sao_Paulo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automation_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  routine_slot TEXT NOT NULL CHECK (routine_slot IN ('morning', 'daytime', 'evening', 'custom')),
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  time_of_day TEXT NOT NULL DEFAULT '08:00',
  interval_minutes INTEGER CHECK (interval_minutes IS NULL OR (interval_minutes >= 30 AND interval_minutes <= 1440)),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_automation_schedules_user_slug UNIQUE (user_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_automation_schedules_user_active
  ON public.automation_schedules (user_id, is_active);

DROP TRIGGER IF EXISTS trg_automation_schedules_updated_at ON public.automation_schedules;
CREATE TRIGGER trg_automation_schedules_updated_at
  BEFORE UPDATE ON public.automation_schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. automation_executions (histórico de execução de workflows e rotinas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automation_executions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  workflow_id UUID REFERENCES public.automation_workflows(id) ON DELETE SET NULL,
  schedule_id UUID REFERENCES public.automation_schedules(id) ON DELETE SET NULL,
  execution_kind TEXT NOT NULL CHECK (execution_kind IN ('workflow', 'schedule')),
  trigger_event TEXT NOT NULL,
  dedup_key TEXT,
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'completed', 'skipped_paused', 'skipped_dedup', 'awaiting_approval', 'failed')),
  summary TEXT NOT NULL DEFAULT '',
  result_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_automation_executions_user_started
  ON public.automation_executions (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_automation_executions_dedup
  ON public.automation_executions (user_id, dedup_key, started_at DESC)
  WHERE dedup_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 12. ai_approvals (portão de aprovação humana obrigatória para ações sensíveis)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  task_id UUID REFERENCES public.ai_agent_tasks(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  campaign_id UUID REFERENCES public.smart_campaigns(id) ON DELETE SET NULL,
  publication_job_id UUID REFERENCES public.publication_jobs(id) ON DELETE SET NULL,
  agent_slug TEXT NOT NULL,
  action_type TEXT NOT NULL CHECK (
    action_type IN (
      'publish_external',
      'send_message',
      'create_product_from_offer',
      'approve_smart_campaign',
      'reprocess_publication',
      'update_coupon_content',
      'change_integration',
      'extra_spend',
      'irreversible_delete'
    )
  ),
  risk_level TEXT NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  decision_notes TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_approvals_user_status
  ON public.ai_approvals (user_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_ai_approvals_updated_at ON public.ai_approvals;
CREATE TRIGGER trg_ai_approvals_updated_at
  BEFORE UPDATE ON public.ai_approvals
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 13. ai_usage_events (controle granular de consumo e custo por agente/modelo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_usage_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES public.ai_agents(id) ON DELETE SET NULL,
  run_id UUID REFERENCES public.ai_agent_runs(id) ON DELETE SET NULL,
  agent_slug TEXT NOT NULL,
  operation_name TEXT NOT NULL,
  model TEXT NOT NULL,
  task_complexity TEXT NOT NULL DEFAULT 'simple' CHECK (task_complexity IN ('simple', 'complex')),
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  blocked_by_budget BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_events_user_created
  ON public.ai_usage_events (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_events_user_agent
  ON public.ai_usage_events (user_id, agent_slug, created_at DESC);

-- ----------------------------------------------------------------------------
-- 14. Atualização retrocompatível de ai_recommendations (Fase 5 -> Fase 6)
-- ----------------------------------------------------------------------------
ALTER TABLE public.ai_recommendations
  ADD COLUMN IF NOT EXISTS agent_slug TEXT,
  ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES public.ai_agent_tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS run_id UUID REFERENCES public.ai_agent_runs(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS confidence_label TEXT NOT NULL DEFAULT 'fact';

ALTER TABLE public.ai_recommendations
  DROP CONSTRAINT IF EXISTS ai_recommendations_confidence_label_check;
ALTER TABLE public.ai_recommendations
  ADD CONSTRAINT ai_recommendations_confidence_label_check
  CHECK (confidence_label IN ('fact', 'estimate', 'hypothesis'));

ALTER TABLE public.ai_recommendations
  DROP CONSTRAINT IF EXISTS ai_recommendations_recommendation_type_check;
ALTER TABLE public.ai_recommendations
  ADD CONSTRAINT ai_recommendations_recommendation_type_check
  CHECK (
    recommendation_type IN (
      'republish_winner',
      'replace_expired',
      'monitor_price_drop',
      'prioritize_marketplace',
      'test_format',
      'review_low_campaign',
      'radar_opportunity',
      'campaign_suggestion',
      'operations_alert',
      'coupon_review'
    )
  );

-- ----------------------------------------------------------------------------
-- 15. Permissões e RLS rigoroso em todas as tabelas da Fase 6
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.ai_agents,
  public.ai_budgets,
  public.smart_campaigns,
  public.smart_campaign_products,
  public.ai_conversations,
  public.ai_messages,
  public.ai_agent_tasks,
  public.ai_agent_runs,
  public.ai_agent_logs,
  public.ai_agent_memory,
  public.automation_workflows,
  public.automation_triggers,
  public.automation_actions,
  public.automation_schedules,
  public.automation_executions,
  public.ai_approvals,
  public.ai_usage_events
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.ai_agents,
  public.ai_budgets,
  public.smart_campaigns,
  public.smart_campaign_products,
  public.ai_conversations,
  public.ai_messages,
  public.ai_agent_tasks,
  public.ai_agent_runs,
  public.ai_agent_logs,
  public.ai_agent_memory,
  public.automation_workflows,
  public.automation_triggers,
  public.automation_actions,
  public.automation_schedules,
  public.automation_executions,
  public.ai_approvals,
  public.ai_usage_events
TO authenticated;

ALTER TABLE public.ai_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.smart_campaign_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_agent_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_agent_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_agent_memory ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_triggers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.automation_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'ai_agents',
    'ai_budgets',
    'smart_campaigns',
    'smart_campaign_products',
    'ai_conversations',
    'ai_messages',
    'ai_agent_tasks',
    'ai_agent_runs',
    'ai_agent_logs',
    'ai_agent_memory',
    'automation_workflows',
    'automation_triggers',
    'automation_actions',
    'automation_schedules',
    'automation_executions',
    'ai_approvals',
    'ai_usage_events'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "%s_select_own" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "%s_select_own" ON public.%I FOR SELECT TO authenticated USING (auth.uid() = user_id);', tbl, tbl);

    EXECUTE format('DROP POLICY IF EXISTS "%s_insert_own" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "%s_insert_own" ON public.%I FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);', tbl, tbl);

    EXECUTE format('DROP POLICY IF EXISTS "%s_update_own" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "%s_update_own" ON public.%I FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);', tbl, tbl);

    EXECUTE format('DROP POLICY IF EXISTS "%s_delete_own" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "%s_delete_own" ON public.%I FOR DELETE TO authenticated USING (auth.uid() = user_id);', tbl, tbl);
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- 16. Bootstrap idempotente dos 5 agentes, orçamento, rotinas e workflows padrão
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_phase6_workspace()
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_wf_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  -- Orçamento e autonomia padrão (Nível 1 Assistido para máxima segurança inicial)
  INSERT INTO public.ai_budgets (user_id, autonomy_level, global_pause, daily_limit_usd, monthly_limit_usd)
  VALUES (v_uid, 1, FALSE, 0.5000, 5.0000)
  ON CONFLICT (user_id) DO NOTHING;

  -- 5 Agentes especializados
  INSERT INTO public.ai_agents (user_id, slug, name, role_title, description, allowed_tools, default_model)
  VALUES
    (
      v_uid,
      'central_assistant',
      'Assistente Central',
      'Coordenador de Agentes',
      'Interpreta solicitações em linguagem natural, delega para os especialistas, consolida resultados e exige aprovação humana para ações sensíveis.',
      '["route_intent","dispatch_agent_task","read_memory","consolidate_report","request_human_approval"]'::jsonb,
      'gemini-2.5-flash'
    ),
    (
      v_uid,
      'radar_agent',
      'Agente Radar',
      'Especialista em Ofertas',
      'Analisa ofertas do Radar, detecta quedas de preço comprovadas, valida cupons, compara oportunidades e sugere achadinhos para aprovação.',
      '["read_radar_offers","read_price_history","read_coupons","read_monitored_products","create_recommendation","stage_product_draft_for_approval"]'::jsonb,
      'gemini-2.5-flash-lite'
    ),
    (
      v_uid,
      'marketing_agent',
      'Agente de Marketing',
      'Especialista em Divulgação',
      'Monta campanhas inteligentes em lote, cria textos persuasivos, legendas, Stories, Reels e WhatsApp e envia tudo para aprovação humana.',
      '["read_products","read_brand_settings","read_memory","generate_content_drafts","create_smart_campaign_draft","request_human_approval"]'::jsonb,
      'gemini-2.5-flash'
    ),
    (
      v_uid,
      'analyst_agent',
      'Agente Analista',
      'Inteligência de Resultados',
      'Avalia vendas atribuídas, comissões, cliques, canais e campanhas, diferenciando fatos, estimativas e hipóteses em relatórios diários, semanais e mensais.',
      '["read_sales_commissions","read_analytics_events","read_channel_insights","read_campaign_performance","generate_analytics_report","create_recommendation"]'::jsonb,
      'gemini-2.5-flash'
    ),
    (
      v_uid,
      'operations_agent',
      'Agente de Operações',
      'Monitoramento Operacional',
      'Monitora integrações, tokens, falhas de publicação, agendamentos, importações, produtos desatualizados e limites de orçamento de IA.',
      '["read_social_accounts","read_publication_jobs","read_radar_logs","read_import_history","read_budget_usage","flag_stale_content","create_operations_alert"]'::jsonb,
      'gemini-2.5-flash-lite'
    )
  ON CONFLICT (user_id, slug) DO NOTHING;

  -- 3 Rotinas agendadas padrão em America/Sao_Paulo
  INSERT INTO public.automation_schedules (user_id, slug, name, description, routine_slot, timezone, time_of_day, interval_minutes, is_active, config)
  VALUES
    (
      v_uid,
      'morning_radar',
      'Rotina da Manhã — Radar e Cupons',
      'Consulta oportunidades do Radar, identifica ofertas relevantes, verifica cupons e produtos monitorados e prepara resumo matinal.',
      'morning',
      'America/Sao_Paulo',
      '08:00',
      NULL,
      TRUE,
      '{"agents":["radar_agent","operations_agent"],"min_score":70}'::jsonb
    ),
    (
      v_uid,
      'intraday_monitor',
      'Rotina Durante o Dia — Monitoramento',
      'Acompanha produtos monitorados, detecta alterações de preço, atualiza alertas e verifica saúde das publicações e integrações.',
      'daytime',
      'America/Sao_Paulo',
      '12:00',
      240,
      TRUE,
      '{"agents":["radar_agent","operations_agent"]}'::jsonb
    ),
    (
      v_uid,
      'end_of_day_summary',
      'Rotina Final do Dia — Resumo Executivo',
      'Consolida conteúdos criados, publicações realizadas, falhas pendentes, resultados disponíveis e prioridades para o dia seguinte.',
      'evening',
      'America/Sao_Paulo',
      '20:00',
      NULL,
      TRUE,
      '{"agents":["analyst_agent","operations_agent"]}'::jsonb
    )
  ON CONFLICT (user_id, slug) DO NOTHING;

  -- 5 Workflows orientados a eventos padrão
  -- WF 1: Queda de preço
  INSERT INTO public.automation_workflows (user_id, slug, name, description, is_active, min_autonomy_level)
  VALUES (
    v_uid,
    'wf_price_drop',
    'Queda de preço em produto monitorado',
    'Quando um produto monitorado registra queda de preço, analisa a oferta e gera uma recomendação priorizada.',
    TRUE,
    1
  )
  ON CONFLICT (user_id, slug) DO NOTHING
  RETURNING id INTO v_wf_id;

  IF v_wf_id IS NOT NULL THEN
    INSERT INTO public.automation_triggers (user_id, workflow_id, event_type, conditions)
    VALUES (v_uid, v_wf_id, 'price_drop', '{"min_drop_percent":5}'::jsonb);
    INSERT INTO public.automation_actions (user_id, workflow_id, step_order, agent_slug, action_type, requires_approval)
    VALUES
      (v_uid, v_wf_id, 1, 'radar_agent', 'analyze_offer', FALSE),
      (v_uid, v_wf_id, 2, 'radar_agent', 'create_recommendation', FALSE);
  END IF;

  -- WF 2: Oferta com pontuação >= 90
  v_wf_id := NULL;
  INSERT INTO public.automation_workflows (user_id, slug, name, description, is_active, min_autonomy_level)
  VALUES (
    v_uid,
    'wf_high_score_offer',
    'Oferta com pontuação >= 90',
    'Quando uma oferta atinge pontuação 90 ou superior, prepara rascunho de achadinho e encaminha para aprovação humana.',
    TRUE,
    2
  )
  ON CONFLICT (user_id, slug) DO NOTHING
  RETURNING id INTO v_wf_id;

  IF v_wf_id IS NOT NULL THEN
    INSERT INTO public.automation_triggers (user_id, workflow_id, event_type, conditions)
    VALUES (v_uid, v_wf_id, 'high_score_offer', '{"min_score":90}'::jsonb);
    INSERT INTO public.automation_actions (user_id, workflow_id, step_order, agent_slug, action_type, requires_approval)
    VALUES (v_uid, v_wf_id, 1, 'radar_agent', 'prepare_product_draft', TRUE);
  END IF;

  -- WF 3: Erro de publicação
  v_wf_id := NULL;
  INSERT INTO public.automation_workflows (user_id, slug, name, description, is_active, min_autonomy_level)
  VALUES (
    v_uid,
    'wf_publication_error',
    'Falha em publicação',
    'Quando uma publicação apresenta erro, registra a falha, diagnostica a causa provável e recomenda reprocessamento.',
    TRUE,
    1
  )
  ON CONFLICT (user_id, slug) DO NOTHING
  RETURNING id INTO v_wf_id;

  IF v_wf_id IS NOT NULL THEN
    INSERT INTO public.automation_triggers (user_id, workflow_id, event_type, conditions)
    VALUES (v_uid, v_wf_id, 'publication_error', '{}'::jsonb);
    INSERT INTO public.automation_actions (user_id, workflow_id, step_order, agent_slug, action_type, requires_approval)
    VALUES
      (v_uid, v_wf_id, 1, 'operations_agent', 'diagnose_error', FALSE),
      (v_uid, v_wf_id, 2, 'operations_agent', 'suggest_reprocess', TRUE);
  END IF;

  -- WF 4: Produto com bom desempenho
  v_wf_id := NULL;
  INSERT INTO public.automation_workflows (user_id, slug, name, description, is_active, min_autonomy_level)
  VALUES (
    v_uid,
    'wf_top_product',
    'Produto com bom desempenho',
    'Quando um produto ativo se destaca em cliques ou vendas atribuídas, recomenda nova campanha de reaproveitamento.',
    TRUE,
    1
  )
  ON CONFLICT (user_id, slug) DO NOTHING
  RETURNING id INTO v_wf_id;

  IF v_wf_id IS NOT NULL THEN
    INSERT INTO public.automation_triggers (user_id, workflow_id, event_type, conditions)
    VALUES (v_uid, v_wf_id, 'top_product_performance', '{"min_clicks":10}'::jsonb);
    INSERT INTO public.automation_actions (user_id, workflow_id, step_order, agent_slug, action_type, requires_approval)
    VALUES (v_uid, v_wf_id, 1, 'marketing_agent', 'prepare_campaign_draft', TRUE);
  END IF;

  -- WF 5: Cupom expirado
  v_wf_id := NULL;
  INSERT INTO public.automation_workflows (user_id, slug, name, description, is_active, min_autonomy_level)
  VALUES (
    v_uid,
    'wf_coupon_expired',
    'Cupom expirado',
    'Quando um cupom expira, sinaliza o cadastro e alerta sobre conteúdos que precisam de revisão antes de novas divulgações.',
    TRUE,
    1
  )
  ON CONFLICT (user_id, slug) DO NOTHING
  RETURNING id INTO v_wf_id;

  IF v_wf_id IS NOT NULL THEN
    INSERT INTO public.automation_triggers (user_id, workflow_id, event_type, conditions)
    VALUES (v_uid, v_wf_id, 'coupon_expired', '{}'::jsonb);
    INSERT INTO public.automation_actions (user_id, workflow_id, step_order, agent_slug, action_type, requires_approval)
    VALUES
      (v_uid, v_wf_id, 1, 'operations_agent', 'flag_content_review', TRUE),
      (v_uid, v_wf_id, 2, 'operations_agent', 'notify_admin', FALSE);
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_phase6_workspace() TO authenticated;
