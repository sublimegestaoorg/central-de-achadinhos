# Fase 5 — Centro de Inteligência, Analytics e Gestão de Resultados

## 1. Fontes dos Dados e Transparência Metodológica
- **Métricas de plataforma (`platform_api`):** Sincronizadas diretamente via Meta Graph API (`GET /{mediaId}/insights` em `/api/analytics/instagram-sync`) somente para publicações concluídas com ID oficial no Instagram.
- **Métricas importadas (`csv_import` / `xlsx_import`):** Importadas dos relatórios oficiais baixados dos portais de afiliados (Mercado Livre, Shopee, Amazon) com arquivo original preservado no bucket privado `affiliate-reports`, fingerprint SHA-256 anti-duplicidade e opção de desfazer importação.
- **Métricas do sistema (`system_tracked`):** Cliques registrados em `/api/track/[linkId]` sem PII (sem IP, sem cookies invasivos), **bloqueados automaticamente para Amazon Associados** em conformidade com a proibição de cloaking/redirecionadores.
- **Métricas manuais (`manual`):** Lançamentos financeiros e de canais registrados manualmente pelo proprietário (ex.: WhatsApp Status/Grupos), sempre sinalizados com sua origem.

## 2. Métricas Disponíveis por Marketplace
- **Mercado Livre:** Cliques (relatório oficial + tracking autorizado preservando parâmetros), pedidos, valor vendido, comissão estimada/aprovada/cancelada/paga.
- **Shopee:** Cliques, pedidos, itens vendidos, valor de vendas, comissão estimada/aprovada/cancelada/paga via CSV/XLSX oficial e Shopee Affiliate Open API.
- **Amazon Associados:** Cliques e vendas de itens enviados (*shipped items*) exclusivamente via relatórios oficiais CSV/XLSX do Amazon Associados Central (sem redirecionadores).

## 3. Banco de Dados — Migration 007
Arquivo: `supabase/migrations/20261128000004_phase5_analytics_intelligence.sql` (e consolidado `supabase/apply_phase5_all.sql`):
- 11 tabelas novas com índices, constraints anti-duplicidade e RLS isolado por `auth.uid()`:
  `report_imports`, `report_import_items`, `affiliate_sales`, `affiliate_commissions`, `analytics_events`, `campaign_performance`, `marketplace_reports`, `channel_insights`, `product_performance`, `ai_insights`, `ai_recommendations`.
- Bucket privado `affiliate-reports` no Supabase Storage com RLS por `{auth.uid()}/*`.

## 4. Estimativa de Custos
- **Analytics, Importação CSV/XLSX, Exportação CSV/XLSX/PDF e Recomendações Determinísticas:** US\$ 0/mês (processamento local/serverless dentro do plano gratuito Vercel + Supabase).
- **Consultor Inteligente (Gemini `gemini-2.5-flash`):** ~US\$ 0,0004 por pergunta/resumo com **cache automático de 6 horas** em `ai_insights` e trava pelo orçamento mensal/diário de IA. Estimativa adicional de **~US\$ 0,10 a US\$ 0,25/mês**.
