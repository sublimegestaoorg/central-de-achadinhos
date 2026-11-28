# Decisões Técnicas — Fase 1 (Central de Achadinhos)

## 1. Arquitetura Geral
- **Next.js App Router** com separação clara entre Server Components (leitura segura no servidor com sessão verificada) e Client Components (interação e formulários validados com Zod).
- **Proteção em dupla camada:**
  1. `src/middleware.ts` renova cookies de sessão do Supabase e bloqueia qualquer rota privada para visitantes não autenticados, redirecionando para `/login`.
  2. `requireAuthenticatedWorkspace()` em `src/app/(app)/layout.tsx` e nas páginas autenticadas valida novamente o usuário via `supabase.auth.getUser()` no servidor.
- **Preparado para multiusuário:** Todas as tabelas de domínio possuem `user_id REFERENCES auth.users(id)` (e `profiles.id REFERENCES auth.users(id)` com campo `role`), isolando dados por usuário via RLS desde o primeiro dia.

## 2. Banco de Dados e Segurança (RLS + Storage)
- **Zero acesso público:** `REVOKE ALL ON TABLE ... FROM anon` em todas as 9 tabelas.
- **RLS estrito por posse:** Cada política `SELECT / INSERT / UPDATE / DELETE` exige `auth.uid() = user_id` (ou `auth.uid() = id` em `profiles`) e valida que chaves estrangeiras pertencem ao mesmo usuário autenticado (`EXISTS (...)` no `WITH CHECK`).
- **Auditoria imutável:** `publication_logs` concede apenas `SELECT` e `INSERT` ao role `authenticated`, impedindo edição/exclusão acidental da trilha de auditoria.
- **Storage privado:** Buckets `brand-assets` e `product-media` são criados com `public = false`. A aplicação gera URLs assinadas temporárias no servidor (`createSignedAssetUrl`) apenas para o usuário autenticado dono do diretório `{user_id}/*`.

## 3. Identidade Visual Configurável
- Nenhuma marca fixa foi inventada. O perfil inicial usa paleta neutra (`#18181B` / `#F4F4F5`) e permite configurar na tela `/configuracoes`:
  - Nome do perfil e `@handle` do Instagram
  - Logotipo e imagem de perfil (via Supabase Storage privado)
  - Cores principal, secundária e de destaque com cálculo automático de contraste legível
  - Tipografia selecionável entre 6 famílias carregadas com `next/font/google`
  - Modelos de publicação reutilizáveis armazenados em `profiles.publication_templates` (JSONB)

## 4. Marketplaces, Canais e Conformidade
- **Marketplaces iniciais:** Mercado Livre (`ML_BR`), Shopee (`SHOPEE_BR`) e Amazon (`AMAZON_BR`), com regras iniciais em `compliance_rules` e adaptadores em `src/lib/marketplaces/adapters.ts` validando domínios oficiais sem scraping.
- **Canais preparados (sem simulação):** Instagram Business (Feed e Stories — preparado para Meta Graph API) e WhatsApp Business (Status, Grupos assistidos e API Oficial Cloud API para mensagens individuais autorizadas com opt-in). Nenhum canal é simulado como conectado e nenhuma automação não oficial do WhatsApp é utilizada.
- **Inteligência Artificial (fases futuras):** Espaço reservado exclusivamente no backend (`GEMINI_API_KEY` em `.env.example` e `src/lib/env.server.ts`) para integração com **Gemini** nas próximas fases, sem chamadas simuladas na Fase 1.

## 5. Estado Vazio Real
- A função `seed_user_workspace` inicializa apenas configurações estruturais (perfil, 3 marketplaces, regras de conformidade e definição dos canais).
- Nenhum produto, link, publicação ou clique fictício é inserido; todos os cards e listas do Dashboard exibem contadores reais (`0`) e estados vazios claros até que o proprietário cadastre dados reais.
