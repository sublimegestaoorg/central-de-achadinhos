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
