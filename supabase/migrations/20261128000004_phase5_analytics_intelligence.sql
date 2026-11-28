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
