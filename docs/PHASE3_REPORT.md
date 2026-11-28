# Fase 3 — Integrações Sociais, Aprovação Obrigatória e Motor de Agendamento

## 1. Integrações Implementadas (Backend Real, Sem Simulação)
- **Instagram Business (Meta Graph API `v21.0`):**
  - OAuth oficial (`/api/integrations/instagram/connect` e `/api/integrations/instagram/callback`) com proteção anti-CSRF (`state` assinado com HMAC-SHA256).
  - Armazenamento de tokens criptografados com **AES-256-GCM** na tabela `public.integration_tokens` (bloqueada para `anon` e `authenticated` no PostgREST; acessível somente no backend via `service_role`).
  - Verificação de permissões concedidas vs. ausentes e renovação de token de longa duração (`/api/integrations/instagram/verify`).
  - Desconexão segura com revogação dos tokens no cofre (`/api/integrations/instagram/disconnect`).
  - Publicação real em 2 etapas (`/{igUserId}/media` + verificação de container + `/{igUserId}/media_publish`) para **Feed (imagem)**, **Vídeos/Reels** e **Stories** (quando conta e permissões permitirem).
- **WhatsApp Business (Compartilhamento Assistido + Módulo Opcional Cloud API):**
  - Fluxo assistido em `/canais/whatsapp` para **Status** (imagem + texto), **Grupos** e **Mensagens individuais** via Web Share API nativa / `wa.me`, preservando integralmente o link de afiliado, com registro de início (`initiated`) e confirmação manual (`shared_confirmed`).
  - **Módulo opcional WhatsApp Cloud API** (`/api/integrations/whatsapp/cloud-send`) restrito a mensagens individuais com consentimento (`opt_in_confirmed: true`) e template aprovado pela Meta.
  - Nenhuma automação não oficial de WhatsApp Web ou Status/Grupos.
- **Motor de Agendamento e Trava de Aprovação:**
  - Fila persistente `scheduled_publications` com fuso `America/Sao_Paulo`, idempotência (`idempotency_key`), lock atômico, até 3 tentativas com backoff exponencial, cancelamento e reprocessamento manual.
  - Worker `/api/scheduler/process` autenticado via `Authorization: Bearer $CRON_SECRET` (com agendamento em `vercel.json` a cada 5 minutos) ou acionamento manual pelo proprietário.
  - **Trava dupla de aprovação:** trigger no PostgreSQL (`trg_publication_jobs_invalidate_approval`) + validação por hash SHA-256 na camada de aplicação invalidam automaticamente a aprovação caso o conteúdo seja editado após aprovado.

## 2. Permissões da Meta Necessárias (Meta Developers)
Para conectar e publicar no Instagram Business em produção:
1. `instagram_basic` — leitura básica da conta Instagram Business.
2. `instagram_content_publish` — criação de containers e publicação de Feed, Reels e Stories.
3. `pages_show_list` — localizar a Página do Facebook vinculada à conta Instagram Business.
4. `pages_read_engagement` — validação de vínculo da Página.
5. `business_management` (recomendada) — quando a conta pertence a um Portfólio Empresarial no Meta Business Suite.

*(Para o módulo opcional de WhatsApp Cloud API: `whatsapp_business_messaging` e `whatsapp_business_management`.)*

## 3. Configurações Externas Pendentes
1. Criar aplicativo do tipo **Business** em https://developers.facebook.com e ativar **Instagram Graph API** (e opcionalmente WhatsApp Cloud API).
2. Garantir que a conta do Instagram seja **Conta Profissional (Business)** vinculada a uma **Página do Facebook**.
3. Cadastrar a Redirect URI oficial no Meta Developers:
   - Local: `http://localhost:3000/api/integrations/instagram/callback`
   - Produção: `https://SEU_DOMINIO/api/integrations/instagram/callback`
4. Submeter o App Review na Meta para uso em produção fora do modo de teste (enquanto em modo de desenvolvimento, funciona com a conta do administrador/desenvolvedor do app).
5. Aplicar a Migration 005 (`supabase/apply_phase3_all.sql`) no Supabase SQL Editor.

## 4. Variáveis de Ambiente Necessárias (Somente Backend — Sem Expor Segredos)
- `SUPABASE_SERVICE_ROLE_KEY` — acesso backend ao cofre `integration_tokens` e ao worker de agendamento.
- `TOKEN_ENCRYPTION_KEY` — chave forte de 32 bytes (`openssl rand -hex 32`) para AES-256-GCM e assinatura OAuth `state`.
- `META_APP_ID` e `META_APP_SECRET` — credenciais do app Meta Developers.
- `META_GRAPH_API_VERSION` — padrão `v21.0`.
- `CRON_SECRET` — token Bearer para proteger `/api/scheduler/process`.
- `WHATSAPP_CLOUD_API_TOKEN` e `WHATSAPP_PHONE_NUMBER_ID` — opcionais, apenas se ativar mensagens individuais pela Cloud API.

## 5. Custos Mensais Estimados (Uso Próprio / Fase 3)
- **Next.js (Vercel Hobby):** US\$ 0/mês (ou Vercel Pro US\$ 20/mês caso precise de cron de alta frequência além dos limites do plano Hobby).
- **Supabase (Free Tier):** US\$ 0/mês até 500 MB de banco e 1 GB de Storage (Supabase Pro: US\$ 25/mês ao escalar).
- **Meta Graph API (Instagram Business):** US\$ 0/mês (uso gratuito dentro dos limites oficiais de publicação — 50 a 100 posts/24h por conta).
- **WhatsApp Business App (Compartilhamento Assistido):** US\$ 0/mês.
- **WhatsApp Cloud API (Módulo Opcional):** tarifação por mensagem de template entregue conforme tabela da Meta Brasil (~US\$ 0,0625 por mensagem de marketing no Brasil; US\$ 0 se não ativado).
- **Google Gemini (`gemini-2.5-flash`):** ~US\$ 0,40 a US\$ 0,60/mês para ~500 produtos.

## 6. Limitações Oficiais das APIs
- **Instagram Graph API:**
  - Não suporta contas pessoais (exige conta Business vinculada a Página do Facebook).
  - Não permite adicionar sticker clicável de link em Stories via API oficial (o sticker de link em Stories é recurso do app nativo).
  - Exige mídia hospedada em URL HTTPS acessível aos servidores da Meta no momento da ingestão (atendido pelas URLs assinadas temporárias do Supabase Storage).
  - Limite oficial de taxa (até 50–100 publicações por conta em janela móvel de 24 horas).
- **WhatsApp Business:**
  - A API oficial da Meta **não** publica em Status e **não** envia mensagens em Grupos; ambos permanecem no fluxo assistido seguro.
  - A WhatsApp Cloud API permite mensagens proativas individuais apenas com **opt-in** explícito e **templates previamente aprovados pela Meta**.
