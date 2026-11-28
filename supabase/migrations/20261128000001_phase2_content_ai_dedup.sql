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
