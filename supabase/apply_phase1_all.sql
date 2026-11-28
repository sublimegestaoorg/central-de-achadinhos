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


-- ============================================================================
-- Migration 002: Row Level Security (RLS), Permissões e Supabase Storage
-- Princípio: Nenhuma tabela sensível acessível publicamente (anon bloqueado).
-- Isolamento estrito por usuário autenticado (auth.uid()), pronto para multiusuário.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Bloquear acesso anônimo e restringir grants ao role authenticated
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE
  public.profiles,
  public.marketplaces,
  public.affiliate_accounts,
  public.social_channels,
  public.products,
  public.affiliate_links,
  public.compliance_rules,
  public.publication_jobs,
  public.publication_logs
FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.profiles,
  public.marketplaces,
  public.affiliate_accounts,
  public.social_channels,
  public.products,
  public.affiliate_links,
  public.compliance_rules,
  public.publication_jobs
TO authenticated;

-- publication_logs é append-only para preservar integridade de auditoria
GRANT SELECT, INSERT ON TABLE public.publication_logs TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. Habilitar RLS em todas as 9 tabelas
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketplaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.compliance_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publication_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.publication_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 3. Políticas RLS — profiles
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT TO authenticated
  USING (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- ----------------------------------------------------------------------------
-- 4. Políticas RLS — marketplaces
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "marketplaces_select_own" ON public.marketplaces;
CREATE POLICY "marketplaces_select_own" ON public.marketplaces
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "marketplaces_insert_own" ON public.marketplaces;
CREATE POLICY "marketplaces_insert_own" ON public.marketplaces
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "marketplaces_update_own" ON public.marketplaces;
CREATE POLICY "marketplaces_update_own" ON public.marketplaces
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "marketplaces_delete_own" ON public.marketplaces;
CREATE POLICY "marketplaces_delete_own" ON public.marketplaces
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 5. Políticas RLS — affiliate_accounts (valida também posse do marketplace)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "affiliate_accounts_select_own" ON public.affiliate_accounts;
CREATE POLICY "affiliate_accounts_select_own" ON public.affiliate_accounts
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "affiliate_accounts_insert_own" ON public.affiliate_accounts;
CREATE POLICY "affiliate_accounts_insert_own" ON public.affiliate_accounts
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.marketplaces m
      WHERE m.id = marketplace_id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "affiliate_accounts_update_own" ON public.affiliate_accounts;
CREATE POLICY "affiliate_accounts_update_own" ON public.affiliate_accounts
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.marketplaces m
      WHERE m.id = marketplace_id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "affiliate_accounts_delete_own" ON public.affiliate_accounts;
CREATE POLICY "affiliate_accounts_delete_own" ON public.affiliate_accounts
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 6. Políticas RLS — social_channels
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "social_channels_select_own" ON public.social_channels;
CREATE POLICY "social_channels_select_own" ON public.social_channels
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "social_channels_insert_own" ON public.social_channels;
CREATE POLICY "social_channels_insert_own" ON public.social_channels
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "social_channels_update_own" ON public.social_channels;
CREATE POLICY "social_channels_update_own" ON public.social_channels
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "social_channels_delete_own" ON public.social_channels;
CREATE POLICY "social_channels_delete_own" ON public.social_channels
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 7. Políticas RLS — products
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "products_select_own" ON public.products;
CREATE POLICY "products_select_own" ON public.products
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "products_insert_own" ON public.products;
CREATE POLICY "products_insert_own" ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.marketplaces m
      WHERE m.id = marketplace_id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "products_update_own" ON public.products;
CREATE POLICY "products_update_own" ON public.products
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.marketplaces m
      WHERE m.id = marketplace_id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "products_delete_own" ON public.products;
CREATE POLICY "products_delete_own" ON public.products
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 8. Políticas RLS — affiliate_links
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "affiliate_links_select_own" ON public.affiliate_links;
CREATE POLICY "affiliate_links_select_own" ON public.affiliate_links
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "affiliate_links_insert_own" ON public.affiliate_links;
CREATE POLICY "affiliate_links_insert_own" ON public.affiliate_links
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.marketplaces m
      WHERE m.id = marketplace_id AND m.user_id = auth.uid()
    )
    AND (
      affiliate_account_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.affiliate_accounts a
        WHERE a.id = affiliate_account_id AND a.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "affiliate_links_update_own" ON public.affiliate_links;
CREATE POLICY "affiliate_links_update_own" ON public.affiliate_links
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "affiliate_links_delete_own" ON public.affiliate_links;
CREATE POLICY "affiliate_links_delete_own" ON public.affiliate_links
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 9. Políticas RLS — compliance_rules
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "compliance_rules_select_own" ON public.compliance_rules;
CREATE POLICY "compliance_rules_select_own" ON public.compliance_rules
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "compliance_rules_insert_own" ON public.compliance_rules;
CREATE POLICY "compliance_rules_insert_own" ON public.compliance_rules
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.marketplaces m
      WHERE m.id = marketplace_id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "compliance_rules_update_own" ON public.compliance_rules;
CREATE POLICY "compliance_rules_update_own" ON public.compliance_rules
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.marketplaces m
      WHERE m.id = marketplace_id AND m.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "compliance_rules_delete_own" ON public.compliance_rules;
CREATE POLICY "compliance_rules_delete_own" ON public.compliance_rules
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 10. Políticas RLS — publication_jobs
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "publication_jobs_select_own" ON public.publication_jobs;
CREATE POLICY "publication_jobs_select_own" ON public.publication_jobs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "publication_jobs_insert_own" ON public.publication_jobs;
CREATE POLICY "publication_jobs_insert_own" ON public.publication_jobs
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_id AND p.user_id = auth.uid()
    )
    AND EXISTS (
      SELECT 1 FROM public.social_channels sc
      WHERE sc.id = social_channel_id AND sc.user_id = auth.uid()
    )
    AND (
      affiliate_link_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.affiliate_links al
        WHERE al.id = affiliate_link_id AND al.user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "publication_jobs_update_own" ON public.publication_jobs;
CREATE POLICY "publication_jobs_update_own" ON public.publication_jobs
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "publication_jobs_delete_own" ON public.publication_jobs;
CREATE POLICY "publication_jobs_delete_own" ON public.publication_jobs
  FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 11. Políticas RLS — publication_logs (somente leitura e inserção pelo dono)
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "publication_logs_select_own" ON public.publication_logs;
CREATE POLICY "publication_logs_select_own" ON public.publication_logs
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "publication_logs_insert_own" ON public.publication_logs;
CREATE POLICY "publication_logs_insert_own" ON public.publication_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (
      publication_job_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.publication_jobs pj
        WHERE pj.id = publication_job_id AND pj.user_id = auth.uid()
      )
    )
  );

-- ----------------------------------------------------------------------------
-- 12. Supabase Storage — buckets privados e políticas isoladas por {user_id}/*
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'brand-assets',
    'brand-assets',
    FALSE,
    5242880,
    ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
  ),
  (
    'product-media',
    'product-media',
    FALSE,
    10485760,
    ARRAY['image/png', 'image/jpeg', 'image/webp']
  )
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "storage_select_own_assets" ON storage.objects;
CREATE POLICY "storage_select_own_assets" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id IN ('brand-assets', 'product-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "storage_insert_own_assets" ON storage.objects;
CREATE POLICY "storage_insert_own_assets" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id IN ('brand-assets', 'product-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "storage_update_own_assets" ON storage.objects;
CREATE POLICY "storage_update_own_assets" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id IN ('brand-assets', 'product-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id IN ('brand-assets', 'product-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "storage_delete_own_assets" ON storage.objects;
CREATE POLICY "storage_delete_own_assets" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id IN ('brand-assets', 'product-media')
    AND (storage.foldername(name))[1] = auth.uid()::text
  );


-- ============================================================================
-- Migration 003: Bootstrap automático de conta (Perfil, Marketplaces, Regras e Canais)
-- Cria apenas configurações estruturais iniciais — NUNCA insere produtos,
-- publicações ou cliques fictícios.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.seed_user_workspace(
  p_user_id UUID,
  p_full_name TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ml_id UUID;
  v_shopee_id UUID;
  v_amazon_id UUID;
BEGIN
  -- 1. Perfil inicial com identidade visual neutra e totalmente configurável
  INSERT INTO public.profiles (
    id,
    role,
    full_name,
    profile_name,
    primary_color,
    secondary_color,
    accent_color,
    typography_font,
    publication_templates
  )
  VALUES (
    p_user_id,
    'owner',
    p_full_name,
    'Central de Achadinhos',
    '#18181B',
    '#F4F4F5',
    '#3F3F46',
    'inter',
    '[
      {
        "id": "tpl-instagram-feed",
        "name": "Instagram Feed — Oferta Padrão",
        "channel": "instagram_business_feed",
        "body": "{{titulo}}\n\nDe {{preco_original}} por {{preco_promocional}}\n{{cupom}}\n\nConfira pelo link na bio ou nos destaques.\n*Preços sujeitos a alteração sem aviso prévio. Link de afiliado.",
        "cta": "Comente EU QUERO ou acesse o link na bio",
        "hashtags": "#achadinhos #ofertas #promocao"
      },
      {
        "id": "tpl-instagram-stories",
        "name": "Instagram Stories — Link Direto",
        "channel": "instagram_business_stories",
        "body": "ACHADINHO DO DIA\n{{titulo}}\nPor {{preco_promocional}} {{cupom}}\n*Link de afiliado — preço sujeito a alteração.",
        "cta": "Toque no sticker de link",
        "hashtags": ""
      },
      {
        "id": "tpl-whatsapp-grupo",
        "name": "WhatsApp — Grupo / Status",
        "channel": "whatsapp_business_group",
        "body": "*{{titulo}}*\n\nPor: *{{preco_promocional}}* (antes {{preco_original}})\n{{cupom}}\n\nAcesse aqui: {{link}}\n\n_Preço e disponibilidade sujeitos a alteração. Divulgação com link de afiliado._",
        "cta": "Garanta enquanto durar o estoque",
        "hashtags": ""
      }
    ]'::jsonb
  )
  ON CONFLICT (id) DO NOTHING;

  -- 2. Marketplaces iniciais obrigatórios: Mercado Livre, Shopee e Amazon
  INSERT INTO public.marketplaces (
    user_id, slug, name, code, adapter_key, base_url, is_active, integration_status, config
  )
  VALUES
    (
      p_user_id,
      'mercadolivre',
      'Mercado Livre',
      'ML_BR',
      'mercadolivre',
      'https://www.mercadolivre.com.br',
      TRUE,
      'not_configured',
      '{"country": "BR", "currency": "BRL", "allowed_domains": ["mercadolivre.com.br", "meli.la", "produto.mercadolivre.com.br"], "supports_official_api": true}'::jsonb
    ),
    (
      p_user_id,
      'shopee',
      'Shopee',
      'SHOPEE_BR',
      'shopee',
      'https://shopee.com.br',
      TRUE,
      'not_configured',
      '{"country": "BR", "currency": "BRL", "allowed_domains": ["shopee.com.br", "s.shopee.com.br", "shope.ee"], "supports_official_api": true}'::jsonb
    ),
    (
      p_user_id,
      'amazon',
      'Amazon',
      'AMAZON_BR',
      'amazon',
      'https://www.amazon.com.br',
      TRUE,
      'not_configured',
      '{"country": "BR", "currency": "BRL", "allowed_domains": ["amazon.com.br", "amzn.to", "a.co"], "supports_official_api": true}'::jsonb
    )
  ON CONFLICT (user_id, slug) DO NOTHING;

  SELECT id INTO v_ml_id FROM public.marketplaces WHERE user_id = p_user_id AND slug = 'mercadolivre';
  SELECT id INTO v_shopee_id FROM public.marketplaces WHERE user_id = p_user_id AND slug = 'shopee';
  SELECT id INTO v_amazon_id FROM public.marketplaces WHERE user_id = p_user_id AND slug = 'amazon';

  -- 3. Regras de conformidade iniciais por marketplace
  IF v_ml_id IS NOT NULL THEN
    INSERT INTO public.compliance_rules (user_id, marketplace_id, rule_code, title, description, severity, rule_config)
    VALUES
      (
        p_user_id,
        v_ml_id,
        'ML_DISCLOSURE',
        'Divulgação de link de afiliado',
        'Informar de forma clara ao público que a publicação contém link de afiliado do Programa de Afiliados do Mercado Livre.',
        'blocking',
        '{"requires_disclosure": true}'::jsonb
      ),
      (
        p_user_id,
        v_ml_id,
        'ML_NO_SCRAPING',
        'Uso exclusivo de link oficial ou API autorizada',
        'Não realizar scraping indiscriminado das páginas do Mercado Livre; utilizar links oficiais gerados pela conta ou API autorizada.',
        'blocking',
        '{"official_api_only": true}'::jsonb
      ),
      (
        p_user_id,
        v_ml_id,
        'ML_PRICE_DISCLAIMER',
        'Aviso de variação de preço',
        'Indicar que preço e estoque podem mudar a qualquer momento no site do anunciante.',
        'warning',
        '{"requires_price_disclaimer": true}'::jsonb
      )
    ON CONFLICT (user_id, marketplace_id, rule_code) DO NOTHING;
  END IF;

  IF v_shopee_id IS NOT NULL THEN
    INSERT INTO public.compliance_rules (user_id, marketplace_id, rule_code, title, description, severity, rule_config)
    VALUES
      (
        p_user_id,
        v_shopee_id,
        'SHOPEE_DISCLOSURE',
        'Transparência de link afiliado Shopee',
        'Sinalizar que a oferta usa link de afiliado da Shopee e validar cupons antes da publicação.',
        'blocking',
        '{"requires_disclosure": true}'::jsonb
      ),
      (
        p_user_id,
        v_shopee_id,
        'SHOPEE_OFFICIAL_API',
        'Integração via Shopee Affiliate Open API',
        'Consultar produtos e gerar links apenas pela Shopee Affiliate Open API oficial ou painel autorizado.',
        'blocking',
        '{"official_api_only": true}'::jsonb
      ),
      (
        p_user_id,
        v_shopee_id,
        'SHOPEE_BRAND_GUIDELINES',
        'Uso adequado de marca e selos',
        'Não alterar logotipos oficiais nem sugerir vínculo institucional direto com a Shopee.',
        'warning',
        '{"brand_compliance": true}'::jsonb
      )
    ON CONFLICT (user_id, marketplace_id, rule_code) DO NOTHING;
  END IF;

  IF v_amazon_id IS NOT NULL THEN
    INSERT INTO public.compliance_rules (user_id, marketplace_id, rule_code, title, description, severity, rule_config)
    VALUES
      (
        p_user_id,
        v_amazon_id,
        'AMAZON_ASSOCIATES_STATEMENT',
        'Declaração obrigatória Amazon Associados',
        'Incluir declaração de participante do Programa de Associados da Amazon ("Como associado da Amazon, ganho com compras qualificadas").',
        'blocking',
        '{"requires_disclosure": true}'::jsonb
      ),
      (
        p_user_id,
        v_amazon_id,
        'AMAZON_PRICE_FRESHNESS',
        'Atualização de preço e disponibilidade (PA-API)',
        'Não exibir preços estáticos desatualizados sem aviso de data/hora ou consulta via PA-API oficial.',
        'blocking',
        '{"requires_price_disclaimer": true, "official_api_only": true}'::jsonb
      ),
      (
        p_user_id,
        v_amazon_id,
        'AMAZON_NO_CLOAKING',
        'Proibido mascarar links da Amazon',
        'Utilizar apenas links oficiais da Amazon ou encurtador oficial (amzn.to), sem redirecionadores que ocultem o destino.',
        'blocking',
        '{"forbid_cloaking": true}'::jsonb
      )
    ON CONFLICT (user_id, marketplace_id, rule_code) DO NOTHING;
  END IF;

  -- 4. Canais iniciais preparados (Instagram Business e WhatsApp Business)
  -- Todos iniciam como 'not_connected' (nunca simular integração ativa)
  IF NOT EXISTS (
    SELECT 1 FROM public.social_channels
    WHERE user_id = p_user_id AND channel_type = 'instagram_business_feed'
  ) THEN
    INSERT INTO public.social_channels (
      user_id, platform, channel_type, name, connection_status, auth_provider, is_active, settings
    ) VALUES (
      p_user_id,
      'instagram',
      'instagram_business_feed',
      'Instagram Business — Feed',
      'not_connected',
      'meta_graph_api',
      TRUE,
      '{"account_type": "business", "format": "feed", "future_auth": "Meta Graph API (OAuth 2.0)", "requires_approval": true}'::jsonb
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.social_channels
    WHERE user_id = p_user_id AND channel_type = 'instagram_business_stories'
  ) THEN
    INSERT INTO public.social_channels (
      user_id, platform, channel_type, name, connection_status, auth_provider, is_active, settings
    ) VALUES (
      p_user_id,
      'instagram',
      'instagram_business_stories',
      'Instagram Business — Stories',
      'not_connected',
      'meta_graph_api',
      TRUE,
      '{"account_type": "business", "format": "stories", "future_auth": "Meta Graph API (OAuth 2.0)", "supports_link_sticker_manual": true}'::jsonb
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.social_channels
    WHERE user_id = p_user_id AND channel_type = 'whatsapp_business_status'
  ) THEN
    INSERT INTO public.social_channels (
      user_id, platform, channel_type, name, connection_status, auth_provider, is_active, settings
    ) VALUES (
      p_user_id,
      'whatsapp',
      'whatsapp_business_status',
      'WhatsApp Business — Status',
      'not_connected',
      'manual_share',
      TRUE,
      '{"mode": "assisted_manual_share", "unofficial_automation_allowed": false, "notes": "Preparado para cópia/compartilhamento assistido de ofertas no Status."}'::jsonb
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.social_channels
    WHERE user_id = p_user_id AND channel_type = 'whatsapp_business_group'
  ) THEN
    INSERT INTO public.social_channels (
      user_id, platform, channel_type, name, connection_status, auth_provider, is_active, settings
    ) VALUES (
      p_user_id,
      'whatsapp',
      'whatsapp_business_group',
      'WhatsApp Business — Grupos',
      'not_connected',
      'manual_share',
      TRUE,
      '{"mode": "assisted_manual_share", "unofficial_automation_allowed": false, "notes": "Compartilhamento assistido em grupos autorizados, sem robôs não oficiais."}'::jsonb
    );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.social_channels
    WHERE user_id = p_user_id AND channel_type = 'whatsapp_official_api'
  ) THEN
    INSERT INTO public.social_channels (
      user_id, platform, channel_type, name, connection_status, auth_provider, is_active, settings
    ) VALUES (
      p_user_id,
      'whatsapp',
      'whatsapp_official_api',
      'WhatsApp Business — API Oficial (Mensagens Individuais)',
      'not_connected',
      'whatsapp_cloud_api',
      TRUE,
      '{"mode": "official_cloud_api", "requires_explicit_opt_in": true, "unofficial_automation_allowed": false, "future_auth": "Meta WhatsApp Cloud API"}'::jsonb
    );
  END IF;
END;
$$;

-- Trigger disparado automaticamente quando um usuário é criado no Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.seed_user_workspace(
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', NULL)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- RPC idempotente para garantir inicialização caso o usuário tenha sido criado antes do trigger
CREATE OR REPLACE FUNCTION public.bootstrap_user_workspace()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado';
  END IF;
  PERFORM public.seed_user_workspace(v_uid, NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.seed_user_workspace(UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.bootstrap_user_workspace() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bootstrap_user_workspace() TO authenticated;
