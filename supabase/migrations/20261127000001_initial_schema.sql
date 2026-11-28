-- ============================================================================
-- Migration 001: Schema inicial da Central de Achadinhos (Fase 1)
-- Tabelas:
--   1. profiles
--   2. marketplaces
--   3. affiliate_accounts
--   4. social_channels
--   5. products
--   6. affiliate_links
--   7. compliance_rules
--   8. publication_jobs
--   9. publication_logs
-- Arquitetura preparada para 1 proprietário inicial e múltiplos usuários futuros.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Trigger helper para manter updated_at sempre sincronizado
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (identidade do usuário e identidade visual configurável)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner'
    CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
  full_name TEXT,
  profile_name TEXT NOT NULL DEFAULT 'Central de Achadinhos',
  instagram_handle TEXT,
  logo_url TEXT,
  avatar_url TEXT,
  primary_color TEXT NOT NULL DEFAULT '#18181B'
    CHECK (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  secondary_color TEXT NOT NULL DEFAULT '#F4F4F5'
    CHECK (secondary_color ~ '^#[0-9A-Fa-f]{6}$'),
  accent_color TEXT NOT NULL DEFAULT '#3F3F46'
    CHECK (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  typography_font TEXT NOT NULL DEFAULT 'inter'
    CHECK (
      typography_font IN (
        'inter',
        'plus-jakarta-sans',
        'dm-sans',
        'poppins',
        'montserrat',
        'merriweather'
      )
    ),
  publication_templates JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.profiles IS
  'Perfil do usuário e identidade visual configurável (nome, logo, avatar, cores, tipografia e modelos de publicação).';

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. marketplaces (Mercado Livre, Shopee, Amazon e expansões futuras)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marketplaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL CHECK (slug IN ('mercadolivre', 'shopee', 'amazon', 'other')),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  adapter_key TEXT NOT NULL CHECK (adapter_key IN ('mercadolivre', 'shopee', 'amazon', 'custom')),
  base_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  integration_status TEXT NOT NULL DEFAULT 'not_configured'
    CHECK (integration_status IN ('not_configured', 'ready', 'connected', 'error')),
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_marketplaces_user_slug UNIQUE (user_id, slug)
);

COMMENT ON TABLE public.marketplaces IS
  'Marketplaces configurados por usuário com identificação, parâmetros não sensíveis e adaptador futuro.';

CREATE INDEX IF NOT EXISTS idx_marketplaces_user_id ON public.marketplaces (user_id);
CREATE INDEX IF NOT EXISTS idx_marketplaces_user_active ON public.marketplaces (user_id, is_active);

CREATE TRIGGER trg_marketplaces_updated_at
  BEFORE UPDATE ON public.marketplaces
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. affiliate_accounts (contas de afiliado por marketplace)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.affiliate_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE CASCADE,
  account_label TEXT NOT NULL,
  affiliate_tag TEXT NOT NULL,
  tracking_id TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'inactive', 'pending_verification')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  credential_env_ref TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.affiliate_accounts IS
  'Contas de afiliado vinculadas aos marketplaces. Segredos reais devem ficar apenas em variáveis de ambiente no backend.';

CREATE INDEX IF NOT EXISTS idx_affiliate_accounts_user_id ON public.affiliate_accounts (user_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_accounts_marketplace_id ON public.affiliate_accounts (marketplace_id);

CREATE TRIGGER trg_affiliate_accounts_updated_at
  BEFORE UPDATE ON public.affiliate_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. social_channels (Instagram Business e WhatsApp Business)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.social_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('instagram', 'whatsapp')),
  channel_type TEXT NOT NULL CHECK (
    channel_type IN (
      'instagram_business_feed',
      'instagram_business_stories',
      'whatsapp_business_status',
      'whatsapp_business_group',
      'whatsapp_official_api'
    )
  ),
  name TEXT NOT NULL,
  handle_or_identifier TEXT,
  connection_status TEXT NOT NULL DEFAULT 'not_connected'
    CHECK (connection_status IN ('not_connected', 'pending_auth', 'connected', 'error')),
  auth_provider TEXT NOT NULL
    CHECK (auth_provider IN ('meta_graph_api', 'whatsapp_cloud_api', 'manual_share')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.social_channels IS
  'Canais de publicação configurados (Instagram Business e WhatsApp Business) preparados para APIs oficiais sem automações não oficiais.';

CREATE INDEX IF NOT EXISTS idx_social_channels_user_id ON public.social_channels (user_id);
CREATE INDEX IF NOT EXISTS idx_social_channels_user_platform ON public.social_channels (user_id, platform);

CREATE TRIGGER trg_social_channels_updated_at
  BEFORE UPDATE ON public.social_channels
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. products (achadinhos cadastrados)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  external_product_id TEXT,
  original_url TEXT NOT NULL,
  image_url TEXT,
  original_price NUMERIC(12, 2) CHECK (original_price IS NULL OR original_price >= 0),
  promo_price NUMERIC(12, 2) CHECK (promo_price IS NULL OR promo_price >= 0),
  currency TEXT NOT NULL DEFAULT 'BRL',
  coupon_code TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'archived')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.products IS
  'Produtos (achadinhos) cadastrados pelo usuário e vinculados a um marketplace.';

CREATE INDEX IF NOT EXISTS idx_products_user_id ON public.products (user_id);
CREATE INDEX IF NOT EXISTS idx_products_marketplace_id ON public.products (marketplace_id);
CREATE INDEX IF NOT EXISTS idx_products_user_status ON public.products (user_id, status);
CREATE INDEX IF NOT EXISTS idx_products_user_created ON public.products (user_id, created_at DESC);

CREATE TRIGGER trg_products_updated_at
  BEFORE UPDATE ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. affiliate_links (links de afiliado e contagem real de cliques)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.affiliate_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE RESTRICT,
  affiliate_account_id UUID REFERENCES public.affiliate_accounts(id) ON DELETE SET NULL,
  affiliate_url TEXT NOT NULL,
  short_code TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  clicks_count BIGINT NOT NULL DEFAULT 0 CHECK (clicks_count >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_clicked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.affiliate_links IS
  'Links de afiliado associados a produtos, contas e contagem real de cliques registrados.';

CREATE INDEX IF NOT EXISTS idx_affiliate_links_user_id ON public.affiliate_links (user_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_links_product_id ON public.affiliate_links (product_id);
CREATE INDEX IF NOT EXISTS idx_affiliate_links_account_id ON public.affiliate_links (affiliate_account_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliate_links_short_code
  ON public.affiliate_links (short_code)
  WHERE short_code IS NOT NULL;

CREATE TRIGGER trg_affiliate_links_updated_at
  BEFORE UPDATE ON public.affiliate_links
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 7. compliance_rules (regras de conformidade por marketplace)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.compliance_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  marketplace_id UUID NOT NULL REFERENCES public.marketplaces(id) ON DELETE CASCADE,
  rule_code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning'
    CHECK (severity IN ('info', 'warning', 'blocking')),
  rule_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_compliance_rules_user_mkt_code UNIQUE (user_id, marketplace_id, rule_code)
);

COMMENT ON TABLE public.compliance_rules IS
  'Regras de conformidade, divulgação obrigatória e políticas oficiais por marketplace.';

CREATE INDEX IF NOT EXISTS idx_compliance_rules_user_id ON public.compliance_rules (user_id);
CREATE INDEX IF NOT EXISTS idx_compliance_rules_marketplace_id ON public.compliance_rules (marketplace_id);

CREATE TRIGGER trg_compliance_rules_updated_at
  BEFORE UPDATE ON public.compliance_rules
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. publication_jobs (fila, aprovação, agendamento e histórico de publicações)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.publication_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  affiliate_link_id UUID REFERENCES public.affiliate_links(id) ON DELETE SET NULL,
  social_channel_id UUID NOT NULL REFERENCES public.social_channels(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (
      status IN (
        'draft',
        'pending_approval',
        'approved',
        'scheduled',
        'publishing',
        'published',
        'failed',
        'rejected',
        'cancelled'
      )
    ),
  caption TEXT NOT NULL DEFAULT '',
  template_name TEXT,
  media_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  scheduled_for TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  error_message TEXT,
  external_post_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.publication_jobs IS
  'Jobs de publicação com fluxo de rascunho, aprovação, agendamento, publicação e controle de falhas.';

CREATE INDEX IF NOT EXISTS idx_publication_jobs_user_id ON public.publication_jobs (user_id);
CREATE INDEX IF NOT EXISTS idx_publication_jobs_user_status ON public.publication_jobs (user_id, status);
CREATE INDEX IF NOT EXISTS idx_publication_jobs_scheduled_for ON public.publication_jobs (user_id, scheduled_for)
  WHERE scheduled_for IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_publication_jobs_product_id ON public.publication_jobs (product_id);
CREATE INDEX IF NOT EXISTS idx_publication_jobs_channel_id ON public.publication_jobs (social_channel_id);

CREATE TRIGGER trg_publication_jobs_updated_at
  BEFORE UPDATE ON public.publication_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. publication_logs (trilha de auditoria e logs de execução)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.publication_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  publication_job_id UUID REFERENCES public.publication_jobs(id) ON DELETE CASCADE,
  level TEXT NOT NULL DEFAULT 'info'
    CHECK (level IN ('info', 'warning', 'error', 'audit')),
  event_type TEXT NOT NULL,
  message TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.publication_logs IS
  'Logs de auditoria e eventos operacionais das publicações e da conta.';

CREATE INDEX IF NOT EXISTS idx_publication_logs_user_created ON public.publication_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_publication_logs_job_id ON public.publication_logs (publication_job_id);
