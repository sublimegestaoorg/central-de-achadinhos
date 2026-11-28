-- ============================================================================
-- Migration 004 (Fase 2): Cadastro Inteligente, Conteúdos Versionados,
-- Estúdio de Criação, Deduplicação de Produtos e Consumo de IA
-- Totalmente aditiva e retrocompatível com a Fase 1.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Evolução de public.products (deduplicação, confirmação de preço e fonte)
-- ----------------------------------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS canonical_key TEXT,
  ADD COLUMN IF NOT EXISTS discount_percent INTEGER
    CHECK (discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100)),
  ADD COLUMN IF NOT EXISTS price_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS image_permission_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (data_source IN ('manual', 'official_api', 'hybrid')),
  ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

COMMENT ON COLUMN public.products.canonical_key IS
  'Chave normalizada por marketplace + ID externo/URL para prevenir duplicidade de produtos por usuário.';
COMMENT ON COLUMN public.products.price_confirmed IS
  'Indica se o preço atual/anterior foi confirmado pelo proprietário ou API oficial para exibição em artes.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_products_user_canonical_key
  ON public.products (user_id, canonical_key)
  WHERE canonical_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_products_user_external_id
  ON public.products (user_id, marketplace_id, external_product_id)
  WHERE external_product_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. Evolução de public.affiliate_links (preservação integral de parâmetros)
-- ----------------------------------------------------------------------------
ALTER TABLE public.affiliate_links
  ADD COLUMN IF NOT EXISTS raw_affiliate_url TEXT,
  ADD COLUMN IF NOT EXISTS preserved_params JSONB NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.affiliate_links.raw_affiliate_url IS
  'URL de afiliado exatamente como colada pelo usuário, preservando integralmente parâmetros e identificadores.';
COMMENT ON COLUMN public.affiliate_links.preserved_params IS
  'Parâmetros de query e identificadores de afiliado extraídos e preservados do link original.';

-- ----------------------------------------------------------------------------
-- 3. Nova tabela: public.product_contents (múltiplas versões de conteúdo por produto)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_contents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  affiliate_link_id UUID REFERENCES public.affiliate_links(id) ON DELETE SET NULL,
  version_number INTEGER NOT NULL DEFAULT 1 CHECK (version_number >= 1),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected', 'saved_for_future', 'archived')),
  commercial_title TEXT NOT NULL DEFAULT '',
  short_description TEXT NOT NULL DEFAULT '',
  instagram_persuasive_text TEXT NOT NULL DEFAULT '',
  instagram_caption TEXT NOT NULL DEFAULT '',
  instagram_stories_text TEXT NOT NULL DEFAULT '',
  whatsapp_status_text TEXT NOT NULL DEFAULT '',
  whatsapp_group_message TEXT NOT NULL DEFAULT '',
  hashtags TEXT NOT NULL DEFAULT '',
  call_to_action TEXT NOT NULL DEFAULT '',
  disclosure_included BOOLEAN NOT NULL DEFAULT TRUE,
  generation_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (generation_source IN ('manual', 'gemini', 'hybrid')),
  ai_model TEXT,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_product_contents_version UNIQUE (product_id, version_number)
);

COMMENT ON TABLE public.product_contents IS
  'Pacotes versionados de conteúdo gerados por IA ou editados manualmente para um mesmo produto.';

CREATE INDEX IF NOT EXISTS idx_product_contents_user_id ON public.product_contents (user_id);
CREATE INDEX IF NOT EXISTS idx_product_contents_product_id ON public.product_contents (product_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_product_contents_user_status ON public.product_contents (user_id, status);

DROP TRIGGER IF EXISTS trg_product_contents_updated_at ON public.product_contents;
CREATE TRIGGER trg_product_contents_updated_at
  BEFORE UPDATE ON public.product_contents
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Nova tabela: public.creative_assets (Estúdio de criação: Feed, Stories, Status)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.creative_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  product_content_id UUID REFERENCES public.product_contents(id) ON DELETE SET NULL,
  format TEXT NOT NULL CHECK (format IN ('feed', 'stories', 'status')),
  headline TEXT NOT NULL,
  subheadline TEXT,
  show_price BOOLEAN NOT NULL DEFAULT FALSE,
  show_discount BOOLEAN NOT NULL DEFAULT FALSE,
  show_coupon BOOLEAN NOT NULL DEFAULT FALSE,
  use_product_image BOOLEAN NOT NULL DEFAULT FALSE,
  disclosure_badge TEXT NOT NULL DEFAULT 'Publi · Link de afiliado',
  design_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  exported_image_path TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_approval', 'approved', 'rejected', 'saved_for_future')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.creative_assets IS
  'Artes de divulgação configuradas no Estúdio de criação para Feed, Stories e WhatsApp Status.';

CREATE INDEX IF NOT EXISTS idx_creative_assets_user_id ON public.creative_assets (user_id);
CREATE INDEX IF NOT EXISTS idx_creative_assets_product_id ON public.creative_assets (product_id);
CREATE INDEX IF NOT EXISTS idx_creative_assets_user_status ON public.creative_assets (user_id, status);

DROP TRIGGER IF EXISTS trg_creative_assets_updated_at ON public.creative_assets;
CREATE TRIGGER trg_creative_assets_updated_at
  BEFORE UPDATE ON public.creative_assets
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. Nova tabela: public.ai_usage_logs (auditoria e consumo real de IA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  product_content_id UUID REFERENCES public.product_contents(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'gemini',
  model TEXT NOT NULL,
  operation TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  status TEXT NOT NULL DEFAULT 'success'
    CHECK (status IN ('success', 'error', 'not_configured')),
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.ai_usage_logs IS
  'Registro de consumo, tokens e custo estimado de chamadas de IA (Gemini) por usuário.';

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_created ON public.ai_usage_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_product_id ON public.ai_usage_logs (product_id);

-- ----------------------------------------------------------------------------
-- 6. Evolução de public.publication_jobs (vínculo com conteúdo, arte e futuro)
-- ----------------------------------------------------------------------------
ALTER TABLE public.publication_jobs
  ADD COLUMN IF NOT EXISTS product_content_id UUID REFERENCES public.product_contents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS creative_asset_id UUID REFERENCES public.creative_assets(id) ON DELETE SET NULL;

ALTER TABLE public.publication_jobs
  DROP CONSTRAINT IF EXISTS publication_jobs_status_check;

ALTER TABLE public.publication_jobs
  ADD CONSTRAINT publication_jobs_status_check
  CHECK (
    status IN (
      'draft',
      'pending_approval',
      'approved',
      'scheduled',
      'saved_for_future',
      'publishing',
      'published',
      'failed',
      'rejected',
      'cancelled'
    )
  );

-- ----------------------------------------------------------------------------
-- 7. Permissões e Row Level Security (RLS) das novas tabelas da Fase 2
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.product_contents,
  public.creative_assets,
  public.ai_usage_logs
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.product_contents,
  public.creative_assets
TO authenticated;

-- ai_usage_logs é append-only (auditoria imutável de consumo)
GRANT SELECT, INSERT ON TABLE public.ai_usage_logs TO authenticated;

ALTER TABLE public.product_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.creative_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;

-- Policies: product_contents
DROP POLICY IF EXISTS "product_contents_select_own" ON public.product_contents;
CREATE POLICY "product_contents_select_own" ON public.product_contents
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "product_contents_insert_own" ON public.product_contents;
CREATE POLICY "product_contents_insert_own" ON public.product_contents
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.user_id = auth.uid()
    )
    AND (
      affiliate_link_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.affiliate_links al
        WHERE al.id = affiliate_link_id AND al.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "product_contents_update_own" ON public.product_contents;
CREATE POLICY "product_contents_update_own" ON public.product_contents
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "product_contents_delete_own" ON public.product_contents;
CREATE POLICY "product_contents_delete_own" ON public.product_contents
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Policies: creative_assets
DROP POLICY IF EXISTS "creative_assets_select_own" ON public.creative_assets;
CREATE POLICY "creative_assets_select_own" ON public.creative_assets
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "creative_assets_insert_own" ON public.creative_assets;
CREATE POLICY "creative_assets_insert_own" ON public.creative_assets
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.user_id = auth.uid()
    )
    AND (
      product_content_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.product_contents pc
        WHERE pc.id = product_content_id AND pc.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "creative_assets_update_own" ON public.creative_assets;
CREATE POLICY "creative_assets_update_own" ON public.creative_assets
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "creative_assets_delete_own" ON public.creative_assets;
CREATE POLICY "creative_assets_delete_own" ON public.creative_assets
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Policies: ai_usage_logs (append-only)
DROP POLICY IF EXISTS "ai_usage_logs_select_own" ON public.ai_usage_logs;
CREATE POLICY "ai_usage_logs_select_own" ON public.ai_usage_logs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "ai_usage_logs_insert_own" ON public.ai_usage_logs;
CREATE POLICY "ai_usage_logs_insert_own" ON public.ai_usage_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      product_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.products p
        WHERE p.id = product_id AND p.user_id = auth.uid()
      )
    )
  );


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


-- ============================================================================
-- Migration 006 (Fase 4): Radar Inteligente de Ofertas com IA
-- Tabelas novas:
--   1. marketplace_sources
--   2. monitored_keywords
--   3. radar_searches
--   4. offer_discoveries
--   5. price_history
--   6. product_monitoring
--   7. coupons
--   8. offer_scores
--   9. radar_alerts
--  10. radar_execution_logs
-- Totalmente aditiva e retrocompatível com Fases 1, 2 e 3.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Configurações do Radar em profiles + vínculo de origem em products
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS radar_settings JSONB NOT NULL DEFAULT '{
    "scoring_weights": {
      "discount_verified": 25,
      "price_evolution": 15,
      "source_reliability": 10,
      "availability": 10,
      "coupon_available": 10,
      "affiliate_commission": 5,
      "category_relevance": 10,
      "editorial_potential": 10,
      "freshness": 5
    },
    "classification_thresholds": {
      "excellent": 80,
      "good": 60,
      "regular": 40
    },
    "alerts": {
      "min_score": 70,
      "min_discount_percent": 20,
      "priority_categories": ["Tecnologia", "Casa e decoração", "Eletrodomésticos"],
      "min_price": null,
      "max_price": null,
      "monitored_marketplaces": ["mercadolivre", "shopee", "amazon"],
      "frequency": "immediate"
    },
    "ai_budget": {
      "monthly_limit_usd": 5.0,
      "daily_max_calls": 30,
      "enabled": true
    }
  }'::jsonb;

-- ----------------------------------------------------------------------------
-- 1. marketplace_sources (fontes autorizadas, limites e cache por marketplace)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketplace_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL DEFAULT 'official_api'
    CHECK (source_type IN ('official_api', 'authorized_feed', 'affiliate_portal', 'manual')),
  display_name TEXT NOT NULL,
  endpoint_url TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  max_requests_per_hour INTEGER NOT NULL DEFAULT 30 CHECK (max_requests_per_hour BETWEEN 1 AND 1000),
  cache_ttl_minutes INTEGER NOT NULL DEFAULT 60 CHECK (cache_ttl_minutes BETWEEN 5 AND 1440),
  requests_window_count INTEGER NOT NULL DEFAULT 0 CHECK (requests_window_count >= 0),
  requests_window_reset_at TIMESTAMPTZ,
  last_synced_at TIMESTAMPTZ,
  last_status TEXT NOT NULL DEFAULT 'not_configured'
    CHECK (last_status IN ('ready', 'not_configured', 'rate_limited', 'error', 'manual_only')),
  last_error TEXT,
  limitations_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_marketplace_sources_user_mkt_type UNIQUE (user_id, marketplace_id, source_type)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_sources_user_id ON public.marketplace_sources (user_id);

DROP TRIGGER IF EXISTS trg_marketplace_sources_updated_at ON public.marketplace_sources;
CREATE TRIGGER trg_marketplace_sources_updated_at
  BEFORE UPDATE ON public.marketplace_sources
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. monitored_keywords (palavras-chave e categorias monitoradas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.monitored_keywords (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID REFERENCES public.marketplaces(id) ON DELETE SET NULL,
  keyword TEXT NOT NULL,
  category TEXT,
  min_price NUMERIC(12, 2) CHECK (min_price IS NULL OR min_price >= 0),
  max_price NUMERIC(12, 2) CHECK (max_price IS NULL OR max_price >= 0),
  min_discount_percent INTEGER CHECK (min_discount_percent IS NULL OR (min_discount_percent >= 0 AND min_discount_percent <= 95)),
  only_with_coupon BOOLEAN NOT NULL DEFAULT FALSE,
  sort_preference TEXT NOT NULL DEFAULT 'relevance'
    CHECK (sort_preference IN ('relevance', 'discount', 'price_asc', 'popularity')),
  interval_minutes INTEGER NOT NULL DEFAULT 240 CHECK (interval_minutes BETWEEN 30 AND 10080),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_run_at TIMESTAMPTZ,
  next_run_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_monitored_keywords_user_active
  ON public.monitored_keywords (user_id, is_active);

DROP TRIGGER IF EXISTS trg_monitored_keywords_updated_at ON public.monitored_keywords;
CREATE TRIGGER trg_monitored_keywords_updated_at
  BEFORE UPDATE ON public.monitored_keywords
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. radar_searches (registro de pesquisas executadas e cache)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.radar_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  monitored_keyword_id UUID REFERENCES public.monitored_keywords(id) ON DELETE SET NULL,
  marketplace_id UUID REFERENCES public.marketplaces(id) ON DELETE SET NULL,
  query_keyword TEXT NOT NULL,
  query_category TEXT,
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  cache_key TEXT,
  cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'skipped_cache', 'not_configured', 'rate_limited', 'failed')),
  results_count INTEGER NOT NULL DEFAULT 0 CHECK (results_count >= 0),
  new_discoveries_count INTEGER NOT NULL DEFAULT 0 CHECK (new_discoveries_count >= 0),
  error_message TEXT,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_radar_searches_user_executed
  ON public.radar_searches (user_id, executed_at DESC);
CREATE INDEX IF NOT EXISTS idx_radar_searches_cache_key
  ON public.radar_searches (user_id, cache_key, executed_at DESC)
  WHERE cache_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 4. offer_discoveries (oportunidades descobertas, deduplicadas por canonical_key)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.offer_discoveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  source_id UUID REFERENCES public.marketplace_sources(id) ON DELETE SET NULL,
  monitored_keyword_id UUID REFERENCES public.monitored_keywords(id) ON DELETE SET NULL,
  canonical_key TEXT NOT NULL,
  external_product_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  image_url TEXT,
  original_url TEXT NOT NULL,
  affiliate_url TEXT,
  current_price NUMERIC(12, 2) CHECK (current_price IS NULL OR current_price >= 0),
  source_previous_price NUMERIC(12, 2) CHECK (source_previous_price IS NULL OR source_previous_price >= 0),
  observed_lowest_price NUMERIC(12, 2) CHECK (observed_lowest_price IS NULL OR observed_lowest_price >= 0),
  observed_highest_price NUMERIC(12, 2) CHECK (observed_highest_price IS NULL OR observed_highest_price >= 0),
  observed_points_count INTEGER NOT NULL DEFAULT 0 CHECK (observed_points_count >= 0),
  discount_percent INTEGER CHECK (discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100)),
  shipping_cost NUMERIC(12, 2) CHECK (shipping_cost IS NULL OR shipping_cost >= 0),
  free_shipping BOOLEAN,
  currency TEXT NOT NULL DEFAULT 'BRL',
  commission_rate NUMERIC(6, 2) CHECK (commission_rate IS NULL OR (commission_rate >= 0 AND commission_rate <= 100)),
  availability_status TEXT NOT NULL DEFAULT 'unknown'
    CHECK (availability_status IN ('in_stock', 'low_stock', 'out_of_stock', 'unknown')),
  source_type TEXT NOT NULL DEFAULT 'manual'
    CHECK (source_type IN ('official_api', 'authorized_feed', 'affiliate_portal', 'manual')),
  status TEXT NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'reviewing', 'approved_for_content', 'converted', 'discarded', 'expired')),
  is_featured BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  data_fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  converted_product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  ai_analysis JSONB,
  last_scored_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_offer_discoveries_user_canonical UNIQUE (user_id, canonical_key)
);

CREATE INDEX IF NOT EXISTS idx_offer_discoveries_user_status
  ON public.offer_discoveries (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_offer_discoveries_user_mkt
  ON public.offer_discoveries (user_id, marketplace_id);
CREATE INDEX IF NOT EXISTS idx_offer_discoveries_user_discount
  ON public.offer_discoveries (user_id, discount_percent DESC NULLS LAST);

DROP TRIGGER IF EXISTS trg_offer_discoveries_updated_at ON public.offer_discoveries;
CREATE TRIGGER trg_offer_discoveries_updated_at
  BEFORE UPDATE ON public.offer_discoveries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Vínculo reverso de origem em public.products (rastreabilidade da oferta que gerou o achadinho)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS origin_offer_id UUID REFERENCES public.offer_discoveries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origin_metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ----------------------------------------------------------------------------
-- 5. price_history (histórico de preços efetivamente observado pelo sistema)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.price_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  offer_discovery_id UUID REFERENCES public.offer_discoveries(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  current_price NUMERIC(12, 2) NOT NULL CHECK (current_price >= 0),
  source_previous_price NUMERIC(12, 2) CHECK (source_previous_price IS NULL OR source_previous_price >= 0),
  shipping_cost NUMERIC(12, 2) CHECK (shipping_cost IS NULL OR shipping_cost >= 0),
  coupon_code TEXT,
  discount_percent INTEGER CHECK (discount_percent IS NULL OR (discount_percent >= 0 AND discount_percent <= 100)),
  source_type TEXT NOT NULL DEFAULT 'manual',
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_history_offer_recorded
  ON public.price_history (offer_discovery_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_price_history_product_recorded
  ON public.price_history (product_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_price_history_user_recorded
  ON public.price_history (user_id, recorded_at DESC);

-- ----------------------------------------------------------------------------
-- 6. product_monitoring (monitoramento individual de produtos)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_monitoring (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
  offer_discovery_id UUID REFERENCES public.offer_discoveries(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  product_url TEXT NOT NULL,
  target_price NUMERIC(12, 2) CHECK (target_price IS NULL OR target_price >= 0),
  min_discount_percent INTEGER CHECK (min_discount_percent IS NULL OR (min_discount_percent >= 0 AND min_discount_percent <= 95)),
  last_observed_price NUMERIC(12, 2) CHECK (last_observed_price IS NULL OR last_observed_price >= 0),
  last_checked_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'triggered')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_monitoring_user_status
  ON public.product_monitoring (user_id, status);

DROP TRIGGER IF EXISTS trg_product_monitoring_updated_at ON public.product_monitoring;
CREATE TRIGGER trg_product_monitoring_updated_at
  BEFORE UPDATE ON public.product_monitoring
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. coupons (cupons encontrados ou cadastrados por marketplace/oferta)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE CASCADE,
  offer_discovery_id UUID REFERENCES public.offer_discoveries(id) ON DELETE CASCADE,
  product_id UUID REFERENCES public.products(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  description TEXT,
  discount_type TEXT NOT NULL DEFAULT 'percent'
    CHECK (discount_type IN ('percent', 'fixed', 'free_shipping')),
  discount_value NUMERIC(12, 2) CHECK (discount_value IS NULL OR discount_value >= 0),
  min_order_value NUMERIC(12, 2) CHECK (min_order_value IS NULL OR min_order_value >= 0),
  valid_from TIMESTAMPTZ,
  valid_until TIMESTAMPTZ,
  source_type TEXT NOT NULL DEFAULT 'manual',
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coupons_user_active ON public.coupons (user_id, is_active);
CREATE INDEX IF NOT EXISTS idx_coupons_offer_id ON public.coupons (offer_discovery_id);

DROP TRIGGER IF EXISTS trg_coupons_updated_at ON public.coupons;
CREATE TRIGGER trg_coupons_updated_at
  BEFORE UPDATE ON public.coupons
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. offer_scores (pontuação explicável de 0 a 100 por oferta)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.offer_scores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  offer_discovery_id UUID NOT NULL REFERENCES public.offer_discoveries(id) ON DELETE CASCADE,
  total_score INTEGER NOT NULL CHECK (total_score BETWEEN 0 AND 100),
  classification TEXT NOT NULL CHECK (classification IN ('excellent', 'good', 'regular', 'weak')),
  factors JSONB NOT NULL DEFAULT '[]'::jsonb,
  weights_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  scored_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_offer_scores_discovery UNIQUE (offer_discovery_id)
);

CREATE INDEX IF NOT EXISTS idx_offer_scores_user_score
  ON public.offer_scores (user_id, total_score DESC);

-- ----------------------------------------------------------------------------
-- 9. radar_alerts (central interna de notificações + preparo para externas)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.radar_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  offer_discovery_id UUID REFERENCES public.offer_discoveries(id) ON DELETE CASCADE,
  product_monitoring_id UUID REFERENCES public.product_monitoring(id) ON DELETE CASCADE,
  coupon_id UUID REFERENCES public.coupons(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL CHECK (
    alert_type IN (
      'price_drop',
      'coupon_found',
      'high_score',
      'monitored_target_reached',
      'expiring_soon'
    )
  ),
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'high', 'urgent')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_radar_alerts_user_unread
  ON public.radar_alerts (user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 10. radar_execution_logs (execuções, consumo de API/IA, cache e erros)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.radar_execution_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID REFERENCES public.marketplaces(id) ON DELETE SET NULL,
  source_id UUID REFERENCES public.marketplace_sources(id) ON DELETE SET NULL,
  execution_type TEXT NOT NULL CHECK (
    execution_type IN ('scheduled_scan', 'manual_scan', 'monitoring_check', 'ai_analysis')
  ),
  status TEXT NOT NULL DEFAULT 'success'
    CHECK (status IN ('success', 'partial', 'skipped_cache', 'not_configured', 'rate_limited', 'error')),
  items_scanned INTEGER NOT NULL DEFAULT 0 CHECK (items_scanned >= 0),
  items_saved INTEGER NOT NULL DEFAULT 0 CHECK (items_saved >= 0),
  alerts_created INTEGER NOT NULL DEFAULT 0 CHECK (alerts_created >= 0),
  api_calls_count INTEGER NOT NULL DEFAULT 0 CHECK (api_calls_count >= 0),
  cache_hits INTEGER NOT NULL DEFAULT 0 CHECK (cache_hits >= 0),
  ai_calls_count INTEGER NOT NULL DEFAULT 0 CHECK (ai_calls_count >= 0),
  ai_estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0 CHECK (ai_estimated_cost_usd >= 0),
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_radar_execution_logs_user_started
  ON public.radar_execution_logs (user_id, started_at DESC);

-- ----------------------------------------------------------------------------
-- 11. Permissões e Row Level Security (RLS) das 10 novas tabelas
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.marketplace_sources,
  public.monitored_keywords,
  public.radar_searches,
  public.offer_discoveries,
  public.price_history,
  public.product_monitoring,
  public.coupons,
  public.offer_scores,
  public.radar_alerts,
  public.radar_execution_logs
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.marketplace_sources,
  public.monitored_keywords,
  public.radar_searches,
  public.offer_discoveries,
  public.price_history,
  public.product_monitoring,
  public.coupons,
  public.offer_scores,
  public.radar_alerts
TO authenticated;

-- radar_execution_logs é append-only
GRANT SELECT, INSERT ON TABLE public.radar_execution_logs TO authenticated;

ALTER TABLE public.marketplace_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.monitored_keywords ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radar_searches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offer_discoveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_monitoring ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.offer_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radar_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radar_execution_logs ENABLE ROW LEVEL SECURITY;

-- Policies padrão owner-isolated por auth.uid()
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'marketplace_sources',
    'monitored_keywords',
    'radar_searches',
    'offer_discoveries',
    'price_history',
    'product_monitoring',
    'coupons',
    'offer_scores',
    'radar_alerts'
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

DROP POLICY IF EXISTS "radar_execution_logs_select_own" ON public.radar_execution_logs;
CREATE POLICY "radar_execution_logs_select_own" ON public.radar_execution_logs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "radar_execution_logs_insert_own" ON public.radar_execution_logs;
CREATE POLICY "radar_execution_logs_insert_own" ON public.radar_execution_logs
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 12. RPC idempotente para inicializar as 3 fontes oficiais do Radar (sem dados falsos)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_radar_sources()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
  v_ml UUID;
  v_shopee UUID;
  v_amazon UUID;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado';
  END IF;

  SELECT id INTO v_ml FROM public.marketplaces WHERE user_id = v_uid AND slug = 'mercadolivre';
  SELECT id INTO v_shopee FROM public.marketplaces WHERE user_id = v_uid AND slug = 'shopee';
  SELECT id INTO v_amazon FROM public.marketplaces WHERE user_id = v_uid AND slug = 'amazon';

  IF v_ml IS NOT NULL THEN
    INSERT INTO public.marketplace_sources (
      user_id, marketplace_id, source_type, display_name, endpoint_url,
      max_requests_per_hour, cache_ttl_minutes, last_status, limitations_note
    ) VALUES (
      v_uid, v_ml, 'official_api', 'Mercado Livre — API Oficial de Catálogo (MLB)',
      'https://api.mercadolibre.com/sites/MLB/search',
      30, 60, 'not_configured',
      'Busca oficial de catálogo via OAuth 2.0 (MERCADOLIVRE_CLIENT_ID/SECRET). Geração de link de afiliado não possui API pública dedicada e é feita no Portal do Afiliado.'
    ) ON CONFLICT (user_id, marketplace_id, source_type) DO NOTHING;
  END IF;

  IF v_shopee IS NOT NULL THEN
    INSERT INTO public.marketplace_sources (
      user_id, marketplace_id, source_type, display_name, endpoint_url,
      max_requests_per_hour, cache_ttl_minutes, last_status, limitations_note
    ) VALUES (
      v_uid, v_shopee, 'official_api', 'Shopee — Affiliate Open API Brasil (GraphQL)',
      'https://open-api.affiliate.shopee.com.br/graphql',
      25, 60, 'not_configured',
      'Requer SHOPEE_AFFILIATE_APP_ID e SHOPEE_AFFILIATE_SECRET + IP autorizado no Shopee Open Platform Console. Retorna comissão oficial e offerLink.'
    ) ON CONFLICT (user_id, marketplace_id, source_type) DO NOTHING;
  END IF;

  IF v_amazon IS NOT NULL THEN
    INSERT INTO public.marketplace_sources (
      user_id, marketplace_id, source_type, display_name, endpoint_url,
      max_requests_per_hour, cache_ttl_minutes, last_status, limitations_note
    ) VALUES (
      v_uid, v_amazon, 'official_api', 'Amazon Associados — Creators API / PA-API 5.0 (BR)',
      'https://webservices.amazon.com.br/paapi5/searchitems',
      20, 90, 'not_configured',
      'Acesso oficial exige conta Amazon Associados aprovada com vendas qualificadas (ex.: mínimo de 10 vendas qualificadas em 30 dias) e credenciais ativas no Associados Central.'
    ) ON CONFLICT (user_id, marketplace_id, source_type) DO NOTHING;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_radar_sources() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_radar_sources() TO authenticated;


-- ============================================================================
-- Migration 007 (Fase 5): Centro de Inteligência, Analytics e Gestão de Resultados
-- Tabelas novas (11 obrigatórias):
--   1. report_imports
--   2. report_import_items
--   3. affiliate_sales
--   4. affiliate_commissions
--   5. analytics_events
--   6. campaign_performance
--   7. marketplace_reports
--   8. channel_insights
--   9. product_performance
--  10. ai_insights
--  11. ai_recommendations
-- Totalmente aditiva e retrocompatível com Fases 1, 2, 3 e 4.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. report_imports (histórico de importações CSV/XLSX com preservação do arquivo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.report_imports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  file_name TEXT NOT NULL,
  file_format TEXT NOT NULL CHECK (file_format IN ('csv', 'xlsx')),
  storage_file_path TEXT,
  column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
  total_rows INTEGER NOT NULL DEFAULT 0 CHECK (total_rows >= 0),
  imported_rows INTEGER NOT NULL DEFAULT 0 CHECK (imported_rows >= 0),
  duplicate_rows INTEGER NOT NULL DEFAULT 0 CHECK (duplicate_rows >= 0),
  invalid_rows INTEGER NOT NULL DEFAULT 0 CHECK (invalid_rows >= 0),
  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('previewed', 'completed', 'undone', 'failed')),
  error_summary TEXT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  undone_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_imports_user_created
  ON public.report_imports (user_id, imported_at DESC);

-- ----------------------------------------------------------------------------
-- 2. affiliate_sales (vendas atribuídas — API oficial, importação ou manual)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.affiliate_sales (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  affiliate_link_id UUID REFERENCES public.affiliate_links(id) ON DELETE SET NULL,
  publication_job_id UUID REFERENCES public.publication_jobs(id) ON DELETE SET NULL,
  report_import_id UUID REFERENCES public.report_imports(id) ON DELETE SET NULL,
  external_order_id TEXT,
  row_fingerprint TEXT NOT NULL,
  product_title_snapshot TEXT,
  campaign_code TEXT,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  order_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (order_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL',
  sale_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (sale_status IN ('pending', 'approved', 'cancelled', 'refunded')),
  sale_date TIMESTAMPTZ NOT NULL,
  approved_date TIMESTAMPTZ,
  data_origin TEXT NOT NULL DEFAULT 'manual'
    CHECK (data_origin IN ('official_api', 'csv_import', 'xlsx_import', 'manual')),
  attribution_verified BOOLEAN NOT NULL DEFAULT FALSE,
  raw_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_affiliate_sales_user_mkt_fingerprint UNIQUE (user_id, marketplace_id, row_fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_sales_user_date
  ON public.affiliate_sales (user_id, sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_sales_product
  ON public.affiliate_sales (product_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_sales_import
  ON public.affiliate_sales (report_import_id);

DROP TRIGGER IF EXISTS trg_affiliate_sales_updated_at ON public.affiliate_sales;
CREATE TRIGGER trg_affiliate_sales_updated_at
  BEFORE UPDATE ON public.affiliate_sales
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. affiliate_commissions (controle financeiro de comissões)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.affiliate_commissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  affiliate_sale_id UUID REFERENCES public.affiliate_sales(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  report_import_id UUID REFERENCES public.report_imports(id) ON DELETE SET NULL,
  row_fingerprint TEXT NOT NULL,
  product_title_snapshot TEXT,
  sale_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (sale_amount >= 0),
  commission_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  commission_rate NUMERIC(6, 2) CHECK (commission_rate IS NULL OR (commission_rate >= 0 AND commission_rate <= 100)),
  currency TEXT NOT NULL DEFAULT 'BRL',
  status TEXT NOT NULL DEFAULT 'estimated'
    CHECK (status IN ('estimated', 'pending', 'approved', 'paid', 'cancelled')),
  sale_date TIMESTAMPTZ NOT NULL,
  approval_date TIMESTAMPTZ,
  payment_date TIMESTAMPTZ,
  payment_reference TEXT,
  data_origin TEXT NOT NULL DEFAULT 'manual'
    CHECK (data_origin IN ('official_api', 'csv_import', 'xlsx_import', 'manual')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_affiliate_commissions_user_mkt_fp UNIQUE (user_id, marketplace_id, row_fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_user_date
  ON public.affiliate_commissions (user_id, sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_user_status
  ON public.affiliate_commissions (user_id, status);
CREATE INDEX IF NOT EXISTS idx_affiliate_commissions_import
  ON public.affiliate_commissions (report_import_id);

DROP TRIGGER IF EXISTS trg_affiliate_commissions_updated_at ON public.affiliate_commissions;
CREATE TRIGGER trg_affiliate_commissions_updated_at
  BEFORE UPDATE ON public.affiliate_commissions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. report_import_items (detalhe linha a linha de cada importação)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.report_import_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  report_import_id UUID NOT NULL REFERENCES public.report_imports(id) ON DELETE CASCADE,
  row_index INTEGER NOT NULL CHECK (row_index >= 1),
  row_fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('imported', 'duplicate', 'invalid', 'undone')),
  validation_error TEXT,
  created_sale_id UUID REFERENCES public.affiliate_sales(id) ON DELETE SET NULL,
  created_commission_id UUID REFERENCES public.affiliate_commissions(id) ON DELETE SET NULL,
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_import_items_import
  ON public.report_import_items (report_import_id, row_index);

-- ----------------------------------------------------------------------------
-- 5. analytics_events (cliques e eventos sem PII / sem rastreamento invasivo)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID REFERENCES public.marketplaces(id) ON DELETE SET NULL,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  affiliate_link_id UUID REFERENCES public.affiliate_links(id) ON DELETE SET NULL,
  publication_job_id UUID REFERENCES public.publication_jobs(id) ON DELETE SET NULL,
  social_channel_id UUID REFERENCES public.social_channels(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('click', 'assisted_share', 'report_click_sync')),
  campaign_code TEXT,
  channel_source TEXT,
  metric_origin TEXT NOT NULL DEFAULT 'system_tracked'
    CHECK (metric_origin IN ('platform_api', 'system_tracked', 'manual', 'report_import')),
  event_count INTEGER NOT NULL DEFAULT 1 CHECK (event_count >= 1),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_user_occurred
  ON public.analytics_events (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_product
  ON public.analytics_events (product_id);
CREATE INDEX IF NOT EXISTS idx_analytics_events_campaign
  ON public.analytics_events (user_id, campaign_code)
  WHERE campaign_code IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 6. campaign_performance (desempenho consolidado por campanha)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.campaign_performance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  campaign_code TEXT NOT NULL,
  campaign_name TEXT NOT NULL,
  marketplace_id UUID REFERENCES public.marketplaces(id) ON DELETE SET NULL,
  social_channel_id UUID REFERENCES public.social_channels(id) ON DELETE SET NULL,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  orders_count INTEGER NOT NULL DEFAULT 0 CHECK (orders_count >= 0),
  sales_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (sales_amount >= 0),
  estimated_commission NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_commission >= 0),
  approved_commission NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (approved_commission >= 0),
  conversion_rate NUMERIC(6, 2),
  metric_origin TEXT NOT NULL DEFAULT 'system_tracked',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_campaign_perf_user_code_period UNIQUE (user_id, campaign_code, period_start, period_end)
);

-- ----------------------------------------------------------------------------
-- 7. marketplace_reports (relatórios consolidados e cache por marketplace)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketplace_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  orders_count INTEGER NOT NULL DEFAULT 0 CHECK (orders_count >= 0),
  items_sold INTEGER NOT NULL DEFAULT 0 CHECK (items_sold >= 0),
  sales_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (sales_amount >= 0),
  estimated_commission NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_commission >= 0),
  approved_commission NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (approved_commission >= 0),
  cancelled_commission NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cancelled_commission >= 0),
  paid_commission NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_commission >= 0),
  conversion_rate NUMERIC(6, 2),
  metric_definitions JSONB NOT NULL DEFAULT '{}'::jsonb,
  data_origin TEXT NOT NULL DEFAULT 'report_import',
  cached_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_marketplace_reports_period UNIQUE (user_id, marketplace_id, period_start, period_end)
);

-- ----------------------------------------------------------------------------
-- 8. channel_insights (desempenho por formato e canal com origem explícita)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  social_channel_id UUID REFERENCES public.social_channels(id) ON DELETE SET NULL,
  publication_job_id UUID REFERENCES public.publication_jobs(id) ON DELETE SET NULL,
  format_key TEXT NOT NULL CHECK (
    format_key IN (
      'instagram_feed',
      'instagram_stories',
      'instagram_reels',
      'whatsapp_status',
      'whatsapp_group',
      'whatsapp_individual'
    )
  ),
  metric_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reach INTEGER CHECK (reach IS NULL OR reach >= 0),
  impressions INTEGER CHECK (impressions IS NULL OR impressions >= 0),
  views INTEGER CHECK (views IS NULL OR views >= 0),
  likes INTEGER CHECK (likes IS NULL OR likes >= 0),
  comments INTEGER CHECK (comments IS NULL OR comments >= 0),
  shares INTEGER CHECK (shares IS NULL OR shares >= 0),
  saves INTEGER CHECK (saves IS NULL OR saves >= 0),
  clicks INTEGER CHECK (clicks IS NULL OR clicks >= 0),
  attributed_sales INTEGER CHECK (attributed_sales IS NULL OR attributed_sales >= 0),
  metric_origin TEXT NOT NULL DEFAULT 'manual'
    CHECK (metric_origin IN ('platform_api', 'system_tracked', 'manual')),
  notes TEXT,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_channel_insights_user_date
  ON public.channel_insights (user_id, metric_date DESC);
CREATE INDEX IF NOT EXISTS idx_channel_insights_format
  ON public.channel_insights (user_id, format_key);

DROP TRIGGER IF EXISTS trg_channel_insights_updated_at ON public.channel_insights;
CREATE TRIGGER trg_channel_insights_updated_at
  BEFORE UPDATE ON public.channel_insights
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. product_performance (cache de ranking e histórico por produto)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_performance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE CASCADE,
  period_key TEXT NOT NULL,
  clicks_count INTEGER NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  orders_count INTEGER NOT NULL DEFAULT 0 CHECK (orders_count >= 0),
  sales_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (sales_amount >= 0),
  commission_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (commission_total >= 0),
  conversion_rate NUMERIC(6, 2),
  last_published_at TIMESTAMPTZ,
  republish_recommended BOOLEAN NOT NULL DEFAULT FALSE,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_product_performance_period UNIQUE (user_id, product_id, period_key)
);

-- ----------------------------------------------------------------------------
-- 10. ai_insights (resumos e respostas cacheadas do Consultor Inteligente)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_insights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  insight_type TEXT NOT NULL CHECK (
    insight_type IN ('daily', 'weekly', 'monthly', 'qa', 'marketplace_comparison')
  ),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  question TEXT,
  answer_summary TEXT NOT NULL,
  supporting_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  limitations TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  cache_key TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_insights_user_created
  ON public.ai_insights (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_insights_cache
  ON public.ai_insights (user_id, cache_key, expires_at DESC)
  WHERE cache_key IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 11. ai_recommendations (recomendações acionáveis com aprovação humana)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recommendation_type TEXT NOT NULL CHECK (
    recommendation_type IN (
      'republish_winner',
      'replace_expired',
      'monitor_price_drop',
      'prioritize_marketplace',
      'test_format',
      'review_low_campaign'
    )
  ),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  suggested_action TEXT NOT NULL,
  supporting_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  marketplace_id UUID REFERENCES public.marketplaces(id) ON DELETE SET NULL,
  campaign_code TEXT,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'executed', 'ignored')),
  acted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_recommendations_user_status
  ON public.ai_recommendations (user_id, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_ai_recommendations_updated_at ON public.ai_recommendations;
CREATE TRIGGER trg_ai_recommendations_updated_at
  BEFORE UPDATE ON public.ai_recommendations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 12. Permissões, RLS nas 11 tabelas e bucket privado `affiliate-reports`
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.report_imports,
  public.report_import_items,
  public.affiliate_sales,
  public.affiliate_commissions,
  public.analytics_events,
  public.campaign_performance,
  public.marketplace_reports,
  public.channel_insights,
  public.product_performance,
  public.ai_insights,
  public.ai_recommendations
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.report_imports,
  public.report_import_items,
  public.affiliate_sales,
  public.affiliate_commissions,
  public.analytics_events,
  public.campaign_performance,
  public.marketplace_reports,
  public.channel_insights,
  public.product_performance,
  public.ai_insights,
  public.ai_recommendations
TO authenticated;

ALTER TABLE public.report_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_import_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_commissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.campaign_performance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplace_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_performance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_recommendations ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'report_imports',
    'report_import_items',
    'affiliate_sales',
    'affiliate_commissions',
    'analytics_events',
    'campaign_performance',
    'marketplace_reports',
    'channel_insights',
    'product_performance',
    'ai_insights',
    'ai_recommendations'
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

-- Bucket privado para preservar arquivos originais CSV/XLSX importados
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'affiliate-reports',
  'affiliate-reports',
  FALSE,
  15728640,
  ARRAY[
    'text/csv',
    'application/csv',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "storage_own_affiliate_reports_select" ON storage.objects;
CREATE POLICY "storage_own_affiliate_reports_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'affiliate-reports' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "storage_own_affiliate_reports_insert" ON storage.objects;
CREATE POLICY "storage_own_affiliate_reports_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'affiliate-reports' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "storage_own_affiliate_reports_delete" ON storage.objects;
CREATE POLICY "storage_own_affiliate_reports_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'affiliate-reports' AND (storage.foldername(name))[1] = auth.uid()::text);
