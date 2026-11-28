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
