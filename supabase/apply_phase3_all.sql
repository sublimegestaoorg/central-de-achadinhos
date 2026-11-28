-- ============================================================================
-- Migration 005 (Fase 3): Integrações Sociais Oficiais, Cofre de Tokens,
-- Trava de Aprovação Obrigatória, Motor de Agendamento e Conformidade por Canal
-- Totalmente aditiva e retrocompatível com Fases 1 e 2.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Nova tabela: public.social_accounts (contas sociais conectadas oficialmente)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.social_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  social_channel_id UUID REFERENCES public.social_channels(id) ON DELETE SET NULL,
  platform TEXT NOT NULL CHECK (platform IN ('instagram', 'whatsapp')),
  external_account_id TEXT NOT NULL,
  facebook_page_id TEXT,
  username TEXT,
  display_name TEXT,
  profile_picture_url TEXT,
  account_type TEXT NOT NULL DEFAULT 'business',
  granted_scopes TEXT[] NOT NULL DEFAULT '{}',
  missing_scopes TEXT[] NOT NULL DEFAULT '{}',
  connection_status TEXT NOT NULL DEFAULT 'disconnected'
    CHECK (
      connection_status IN (
        'connected',
        'expired',
        'insufficient_permissions',
        'disconnected',
        'error'
      )
    ),
  token_expires_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_social_accounts_user_platform_ext UNIQUE (user_id, platform, external_account_id)
);

COMMENT ON TABLE public.social_accounts IS
  'Metadados não sensíveis de contas oficiais conectadas (Instagram Business / WhatsApp Cloud API). Tokens nunca ficam nesta tabela.';

CREATE INDEX IF NOT EXISTS idx_social_accounts_user_id ON public.social_accounts (user_id);
CREATE INDEX IF NOT EXISTS idx_social_accounts_user_platform ON public.social_accounts (user_id, platform);

DROP TRIGGER IF EXISTS trg_social_accounts_updated_at ON public.social_accounts;
CREATE TRIGGER trg_social_accounts_updated_at
  BEFORE UPDATE ON public.social_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Vincula social_channels à conta oficial quando conectada
ALTER TABLE public.social_channels
  ADD COLUMN IF NOT EXISTS social_account_id UUID REFERENCES public.social_accounts(id) ON DELETE SET NULL;

-- ----------------------------------------------------------------------------
-- 2. Nova tabela: public.integration_tokens (COFRE EXCLUSIVO DO BACKEND)
--    Tokens criptografados com AES-256-GCM; ZERO acesso para anon/authenticated.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.integration_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  social_account_id UUID NOT NULL REFERENCES public.social_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('meta_instagram', 'whatsapp_cloud_api')),
  encrypted_access_token TEXT NOT NULL,
  token_iv TEXT NOT NULL,
  token_auth_tag TEXT NOT NULL,
  token_type TEXT NOT NULL DEFAULT 'bearer',
  scopes TEXT[] NOT NULL DEFAULT '{}',
  expires_at TIMESTAMPTZ,
  last_refreshed_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_integration_tokens_account_provider UNIQUE (social_account_id, provider)
);

COMMENT ON TABLE public.integration_tokens IS
  'Cofre seguro de tokens OAuth criptografados (AES-256-GCM). Acesso exclusivo ao backend via service_role; bloqueado para anon e authenticated.';

CREATE INDEX IF NOT EXISTS idx_integration_tokens_user_id ON public.integration_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_integration_tokens_expires ON public.integration_tokens (expires_at)
  WHERE revoked_at IS NULL;

DROP TRIGGER IF EXISTS trg_integration_tokens_updated_at ON public.integration_tokens;
CREATE TRIGGER trg_integration_tokens_updated_at
  BEFORE UPDATE ON public.integration_tokens
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. Evolução de public.compliance_rules (regras por marketplace x canal)
-- ----------------------------------------------------------------------------
ALTER TABLE public.compliance_rules
  ADD COLUMN IF NOT EXISTS channel_platform TEXT NOT NULL DEFAULT 'all'
    CHECK (channel_platform IN ('all', 'instagram', 'whatsapp')),
  ADD COLUMN IF NOT EXISTS confirmed_by_owner BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.compliance_rules.confirmed_by_owner IS
  'Se FALSE em uma regra blocking ativa, o motor bloqueia publicação automática e exige revisão humana.';

-- ----------------------------------------------------------------------------
-- 4. Evolução de public.publication_jobs (aprovação por hash, idempotência, WhatsApp assistido)
-- ----------------------------------------------------------------------------
ALTER TABLE public.publication_jobs
  ADD COLUMN IF NOT EXISTS media_type TEXT NOT NULL DEFAULT 'image'
    CHECK (media_type IN ('image', 'video', 'reel', 'story_image', 'story_video', 'text_only')),
  ADD COLUMN IF NOT EXISTS content_hash TEXT,
  ADD COLUMN IF NOT EXISTS approved_content_hash TEXT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS compliance_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS compliance_issues JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS whatsapp_share_state TEXT
    CHECK (
      whatsapp_share_state IS NULL
      OR whatsapp_share_state IN ('not_started', 'initiated', 'shared_confirmed', 'cancelled')
    ),
  ADD COLUMN IF NOT EXISTS whatsapp_share_mode TEXT
    CHECK (
      whatsapp_share_mode IS NULL
      OR whatsapp_share_mode IN ('status', 'group', 'individual_assisted', 'cloud_api_optional')
    ),
  ADD COLUMN IF NOT EXISTS whatsapp_shared_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS uq_publication_jobs_idempotency_key
  ON public.publication_jobs (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 5. Nova tabela: public.approvals (registro explícito e auditável de aprovações)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  publication_job_id UUID NOT NULL REFERENCES public.publication_jobs(id) ON DELETE CASCADE,
  approved_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('approved', 'rejected', 'invalidated')),
  content_hash TEXT NOT NULL,
  compliance_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  invalidated_at TIMESTAMPTZ,
  invalidation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.approvals IS
  'Histórico auditável de aprovações humanas explícitas e invalidações automáticas após edição de conteúdo.';

CREATE INDEX IF NOT EXISTS idx_approvals_user_id ON public.approvals (user_id);
CREATE INDEX IF NOT EXISTS idx_approvals_job_id ON public.approvals (publication_job_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 6. Nova tabela: public.scheduled_publications (fila persistente com retries e idempotência)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.scheduled_publications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  publication_job_id UUID NOT NULL REFERENCES public.publication_jobs(id) ON DELETE CASCADE,
  social_channel_id UUID NOT NULL REFERENCES public.social_channels(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  scheduled_for TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'completed', 'failed', 'cancelled')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 10),
  next_retry_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  last_error TEXT,
  external_reference_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.scheduled_publications IS
  'Fila persistente de agendamentos (America/Sao_Paulo) com controle de tentativas, lock e idempotência.';

CREATE INDEX IF NOT EXISTS idx_scheduled_publications_due
  ON public.scheduled_publications (status, scheduled_for)
  WHERE status IN ('queued', 'failed');
CREATE INDEX IF NOT EXISTS idx_scheduled_publications_user_id
  ON public.scheduled_publications (user_id, scheduled_for DESC);
CREATE INDEX IF NOT EXISTS idx_scheduled_publications_job_id
  ON public.scheduled_publications (publication_job_id);

DROP TRIGGER IF EXISTS trg_scheduled_publications_updated_at ON public.scheduled_publications;
CREATE TRIGGER trg_scheduled_publications_updated_at
  BEFORE UPDATE ON public.scheduled_publications
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. Trigger de segurança no banco: edição pós-aprovação invalida aprovação anterior!
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.invalidate_approval_on_job_edit()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status IN ('approved', 'scheduled')
     AND (
       NEW.caption IS DISTINCT FROM OLD.caption
       OR NEW.media_urls IS DISTINCT FROM OLD.media_urls
       OR NEW.social_channel_id IS DISTINCT FROM OLD.social_channel_id
       OR NEW.affiliate_link_id IS DISTINCT FROM OLD.affiliate_link_id
       OR NEW.media_type IS DISTINCT FROM OLD.media_type
     )
  THEN
    NEW.status := 'pending_approval';
    NEW.approved_by := NULL;
    NEW.approved_at := NULL;
    NEW.approved_content_hash := NULL;
    NEW.compliance_verified := FALSE;

    -- Cancela agendamentos ativos pendentes para este job editado
    UPDATE public.scheduled_publications
       SET status = 'cancelled',
           last_error = 'Cancelado automaticamente: conteúdo editado após aprovação.'
     WHERE publication_job_id = OLD.id
       AND status IN ('queued');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_publication_jobs_invalidate_approval ON public.publication_jobs;
CREATE TRIGGER trg_publication_jobs_invalidate_approval
  BEFORE UPDATE ON public.publication_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.invalidate_approval_on_job_edit();

-- ----------------------------------------------------------------------------
-- 8. Permissões e Row Level Security (RLS) da Fase 3
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.social_accounts,
  public.integration_tokens,
  public.approvals,
  public.scheduled_publications
FROM anon;

-- CRÍTICO: integration_tokens NUNCA pode ser lido ou escrito pelo frontend (nem authenticated)
REVOKE ALL ON TABLE public.integration_tokens FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.social_accounts,
  public.scheduled_publications
TO authenticated;

-- approvals é append-only (exceto invalidação pelo dono/backend)
GRANT SELECT, INSERT, UPDATE ON TABLE public.approvals TO authenticated;

ALTER TABLE public.social_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_publications ENABLE ROW LEVEL SECURITY;

-- Nenhuma policy para authenticated em integration_tokens => bloqueio total no PostgREST!
-- Acesso exclusivamente via service_role no backend.

-- Policies: social_accounts
DROP POLICY IF EXISTS "social_accounts_select_own" ON public.social_accounts;
CREATE POLICY "social_accounts_select_own" ON public.social_accounts
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "social_accounts_insert_own" ON public.social_accounts;
CREATE POLICY "social_accounts_insert_own" ON public.social_accounts
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "social_accounts_update_own" ON public.social_accounts;
CREATE POLICY "social_accounts_update_own" ON public.social_accounts
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "social_accounts_delete_own" ON public.social_accounts;
CREATE POLICY "social_accounts_delete_own" ON public.social_accounts
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Policies: approvals
DROP POLICY IF EXISTS "approvals_select_own" ON public.approvals;
CREATE POLICY "approvals_select_own" ON public.approvals
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "approvals_insert_own" ON public.approvals;
CREATE POLICY "approvals_insert_own" ON public.approvals
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND auth.uid() = approved_by
    AND EXISTS (
      SELECT 1 FROM public.publication_jobs pj
      WHERE pj.id = publication_job_id AND pj.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "approvals_update_own" ON public.approvals;
CREATE POLICY "approvals_update_own" ON public.approvals
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Policies: scheduled_publications
DROP POLICY IF EXISTS "scheduled_publications_select_own" ON public.scheduled_publications;
CREATE POLICY "scheduled_publications_select_own" ON public.scheduled_publications
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "scheduled_publications_insert_own" ON public.scheduled_publications;
CREATE POLICY "scheduled_publications_insert_own" ON public.scheduled_publications
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.publication_jobs pj
      WHERE pj.id = publication_job_id AND pj.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.social_channels sc
      WHERE sc.id = social_channel_id AND sc.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "scheduled_publications_update_own" ON public.scheduled_publications;
CREATE POLICY "scheduled_publications_update_own" ON public.scheduled_publications
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "scheduled_publications_delete_own" ON public.scheduled_publications;
CREATE POLICY "scheduled_publications_delete_own" ON public.scheduled_publications
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);
