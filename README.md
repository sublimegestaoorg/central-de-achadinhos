# Central de Achadinhos — Fase 1 (Fundação do Sistema)

Aplicação web responsiva (PWA) construída com **Next.js (App Router)**, **TypeScript**, **Tailwind CSS** e **Supabase** (PostgreSQL, Auth, Storage e Row Level Security) para gerenciamento profissional de produtos, links de afiliados, regras de conformidade, fila de aprovação e publicações em redes sociais.

---

## Tecnologias Utilizadas

- **Next.js 15 (App Router)** + **React 19** + **TypeScript (strict)**
- **Tailwind CSS 3.4** com tokens dinâmicos para identidade visual configurável
- **Supabase**: PostgreSQL, Auth (`@supabase/ssr`), Storage (buckets privados `brand-assets` e `product-media`) e Row Level Security (RLS)
- **Zod** para validação de formulários e Server Actions
- **Lucide React** para iconografia
- **PWA** (`src/app/manifest.ts` + `public/sw.js` sem cache de dados autenticados)
- **Vitest** para testes unitários de regras de domínio e adaptadores

---

## Pré-requisitos para Execução Local

1. **Node.js 20+** (recomendado 20 LTS ou 22 LTS) e **npm 10+**
2. Um projeto no **[Supabase](https://supabase.com)** (ou **Supabase CLI** + Docker para banco local)

---

## Passo a Passo para Executar Localmente

### 1. Instalar dependências

```bash
npm install
```

### 2. Configurar variáveis de ambiente

Copie o arquivo de exemplo (sem segredos) e preencha com as credenciais do seu projeto Supabase:

```bash
cp .env.example .env.local
```

Preencha no `.env.local`:
- `NEXT_PUBLIC_SUPABASE_URL` — Project URL do Supabase
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Chave pública `anon` / `publishable`
- `SUPABASE_SERVICE_ROLE_KEY` — Opcional na Fase 1 (somente backend, nunca expor ao cliente)
- `NEXT_PUBLIC_APP_URL` — `http://localhost:3000`

### 3. Aplicar as migrations SQL no Supabase

As migrations versionadas ficam em `supabase/migrations/`:

1. `20261127000001_initial_schema.sql` — 9 tabelas, relacionamentos, índices, constraints e triggers `updated_at`
2. `20261127000002_rls_and_storage.sql` — revogação de `anon`, RLS por `auth.uid()` nas 9 tabelas e buckets privados `brand-assets` e `product-media`
3. `20261127000003_bootstrap_defaults.sql` — inicialização automática do perfil, 3 marketplaces (Mercado Livre, Shopee, Amazon), regras de conformidade e estrutura inicial dos canais (Instagram Business e WhatsApp Business)

**Opção A — Via Supabase CLI:**
```bash
supabase link --project-ref <SEU_PROJECT_REF>
supabase db push
```

**Opção B — Via SQL Editor no painel do Supabase:**
Execute os 3 arquivos SQL acima em ordem numérica no **SQL Editor** do seu projeto.

### 4. Configurar URLs de redirecionamento no Supabase Auth

Em **Authentication → URL Configuration**:
- **Site URL:** `http://localhost:3000`
- **Redirect URLs:** `http://localhost:3000/auth/callback`

### 5. Validar build, tipos, testes e iniciar

```bash
npm run typecheck
npm run lint
npm run test
npm run dev
```

Acesse `http://localhost:3000`. Você será redirecionado automaticamente para `/login`, onde poderá criar sua conta de proprietário e entrar no Dashboard.

---

## Documentação Adicional

Consulte [docs/ARCHITECTURE_PHASE1.md](docs/ARCHITECTURE_PHASE1.md) para decisões técnicas, matriz de políticas RLS e roadmap para a Fase 2.
