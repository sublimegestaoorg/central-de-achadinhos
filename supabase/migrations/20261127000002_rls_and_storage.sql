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
