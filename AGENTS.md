# Diretrizes do Projeto — Central de Achadinhos

## Arquitetura
- **Framework:** Next.js (App Router) com TypeScript e Tailwind CSS.
- **Backend / Dados:** Supabase (PostgreSQL, Auth, Storage e Row Level Security).
- **Migrations:** Versionadas em `supabase/migrations/`.

## Regras Obrigatórias
- Não reescrever histórico git já publicado (`git push --force`, rebase/amend de commits remotos).
- Nunca commitar segredos, tokens ou arquivos `.env.local`.
- Credenciais de APIs externas e `SUPABASE_SERVICE_ROLE_KEY` devem permanecer exclusivamente no backend (`src/lib/env.server.ts`).
- Todas as tabelas de domínio no PostgreSQL devem manter RLS habilitado e isolado por usuário autenticado.
- Nunca exibir dados fictícios como resultados reais; usar estados vazios quando não houver registros.
- Não implementar scraping indiscriminado nem automações não oficiais (ex.: WhatsApp não oficial).
