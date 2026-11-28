# Fase 4 — Radar Inteligente de Ofertas com IA

## 1. Análise da Documentação Oficial dos 3 Marketplaces (Consultada antes da implementação)
1. **Mercado Livre (`developers.mercadolivre.com.br`):**
   - **API oficial de catálogo:** `GET https://api.mercadolibre.com/sites/MLB/search` com autenticação OAuth 2.0 (`MERCADOLIVRE_CLIENT_ID` / `MERCADOLIVRE_CLIENT_SECRET` ou `MERCADOLIVRE_ACCESS_TOKEN`).
   - **Limitação oficial do Programa de Afiliados:** o Mercado Livre Brasil não oferece endpoint público oficial dedicado para gerar links de afiliado via API; o link de afiliado continua sendo gerado pelo **Portal do Afiliado** e preservado integralmente ao converter em achadinho.
2. **Shopee (`open-api.affiliate.shopee.com.br/graphql`):**
   - **API oficial:** GraphQL `POST` autenticado com assinatura `SHA256` (`SHOPEE_AFFILIATE_APP_ID` + `SHOPEE_AFFILIATE_SECRET`), suportando `productOfferV2` e `shopeeOfferV2` com retorno oficial de `offerLink`, `productLink` e `commissionRate`.
   - **Requisitos e limites:** exige declaração de IP no *Shopee Open Platform Console* e controle de taxa com backoff exponencial.
3. **Amazon Associados Brasil (`amazon.com.br`, `pt_BR`):**
   - **API oficial:** transição da PA-API 5.0 para **Creators API** (`SearchItems`, `GetItems`, `GetVariations`, `GetBrowseNodes`).
   - **Requisito oficial de elegibilidade:** a Amazon exige conta Amazon Associados aprovada e um mínimo de **vendas qualificadas recentes** (ex.: 10 vendas qualificadas em 30 dias) para desbloquear e manter o acesso à API (suspensa após 30 dias sem vendas qualificadas). Enquanto não desbloqueada, o sistema opera com cadastro manual de oportunidades sem scraping.

## 2. Banco de Dados — Migration 006
Arquivo: `supabase/migrations/20261128000003_phase4_radar_intelligence.sql` (e consolidado `supabase/apply_phase4_all.sql`):
- 10 tabelas novas com índices, deduplicação (`uq_offer_discoveries_user_canonical`) e RLS isolado por `auth.uid()`:
  `marketplace_sources`, `monitored_keywords`, `radar_searches`, `offer_discoveries`, `price_history`, `product_monitoring`, `coupons`, `offer_scores`, `radar_alerts`, `radar_execution_logs`.
- Evolução de `products` (`origin_offer_id`, `origin_metadata`) para rastreabilidade completa da oferta de origem, e `profiles.radar_settings` para pesos, alertas e orçamento de IA.

## 3. Estimativa de Custos Mensais e Consumo de IA
- **Infraestrutura (Vercel Hobby + Supabase Free Tier):** US\$ 0/mês no volume inicial (cron do Radar econômico a cada 4 horas + cache TTL de 60–90 min por fonte).
- **APIs oficiais de Marketplaces:** US\$ 0/mês (gratuitas dentro das cotas dos programas oficiais de afiliados).
- **Gemini (`gemini-2.5-flash` — Análise de Ofertas):**
  - ~500 tokens entrada + ~300 tokens saída por oferta analisada ≈ **US\$ 0,00025 por oferta**.
  - 30 análises/dia (900/mês) ≈ **US\$ 0,23/mês**.
  - Somado à geração de copy da Fase 2 (~US\$ 0,40–0,60/mês), o custo total de IA fica em torno de **US\$ 0,65 a US\$ 0,85/mês**, protegido por teto configurável (`monthly_limit_usd` e `daily_max_calls`) no próprio painel do Radar!

## 4. Próximas Melhorias Recomendadas (Para Fases Futuras)
- Ativar assinatura oficial da Amazon Creators API assim que a conta atingir o requisito de vendas qualificadas.
- Adicionar notificações externas opcionais (e-mail via Resend ou Web Push PWA) conectadas à tabela `radar_alerts`.
- Comparativo lado a lado de ofertas similares entre os 3 marketplaces com IA.
