# Fase 2 — Cadastro Inteligente, Geração de Conteúdo com IA e Estúdio de Criação

## 1. Funcionalidades Implementadas (Preservando 100% da Fase 1)
- **Cadastro Inteligente por Link (`/produtos/novo` + `POST /api/products/inspect-link`):**
  - Identificação automática de **Mercado Livre**, **Shopee** e **Amazon**.
  - Extração automática de IDs oficiais (`MLB...`, `shopId.itemId`, `ASIN`) e preservação integral da URL colada (`raw_affiliate_url`) e de todos os parâmetros de afiliado (`preserved_params`).
  - Consulta oficial somente quando credenciais autorizadas estiverem no backend (Mercado Livre API / Shopee Affiliate Open API), com fallback transparente para preenchimento manual — **zero scraping**.
  - **Prevenção de duplicidade** via `canonical_key` única por usuário (`uq_products_user_canonical_key`), permitindo múltiplas versões de conteúdo e artes para o mesmo produto.
  - Cálculo automático de percentual de desconto + confirmação explícita de preço (`price_confirmed`) e de permissão de uso da imagem (`image_permission_confirmed`).
- **Geração de Conteúdo com IA — Google Gemini (`POST /api/ai/generate-content` + `src/lib/ai/gemini.server.ts`):**
  - Gera os **9 conteúdos obrigatórios** estruturados em JSON: título comercial atrativo, descrição curta, texto persuasivo para Instagram, legenda para Instagram, texto para Instagram Stories, texto para WhatsApp Status, mensagem para grupos de WhatsApp, hashtags relevantes e chamadas para ação.
  - Suporta **regeneração individual por campo** e **edição manual** livre.
  - Regras anti-invenção: nunca inventa preços, descontos, cupons ou avaliações quando não confirmados.
  - Registra consumo real de tokens e custo estimado em `public.ai_usage_logs`.
- **Estúdio de Criação (`/estudio`):**
  - Gerador visual em tempo real com exportação PNG (HTML5 Canvas) em alta resolução para **Feed (1080×1350)**, **Stories (1080×1920)** e **WhatsApp Status (1080×1920)**.
  - Aplica automaticamente a identidade visual configurável do perfil (`profiles`).
  - Respeita conformidade no frontend e no backend (`saveCreativeAssetAction`): só exibe imagem se autorizada, só exibe preço/desconto se confirmados e sempre mantém selo claro de publicidade/link de afiliado.
- **Central de Aprovação Humana (`/aprovacao`):**
  - Fluxo com aprovação humana obrigatória e **zero publicação automática**.
  - Ações completas: **Aprovar**, **Rejeitar (com motivo)**, **Editar legenda**, **Gerar novamente com IA** e **Salvar para publicação futura (`saved_for_future`)**, exibindo também prévia da arte vinculada.

## 2. Custos Estimados de IA (Google Gemini)
Referência pública para `gemini-2.5-flash` (padrão configurado em `GEMINI_MODEL`):
- **Entrada:** ~US\$ 0,15 por 1 milhão de tokens
- **Saída:** ~US\$ 0,60 por 1 milhão de tokens
- **Geração completa de 1 produto (9 campos):** ~600–900 tokens de entrada + ~700–1.000 tokens de saída ≈ **US\$ 0,0005 a US\$ 0,0008 por produto** (menos de 1 centavo de real por achadinho).
- **Regeneração individual de 1 campo:** ~450 tokens de entrada + ~150 tokens de saída ≈ **US\$ 0,00016 por regeneração**.
- **Volume de 500 achadinhos/mês (pacote completo + 2 regenerações cada):** ~**US\$ 0,40 a US\$ 0,60/mês**.
- Todo consumo real fica auditado em `ai_usage_logs` e visível na tela `/relatorios`.
