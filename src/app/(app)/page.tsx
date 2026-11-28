import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  CheckSquare,
  Clock,
  MousePointerClick,
  Package,
  PlusCircle,
  Send,
  Settings,
} from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
} from "@/components/ui/primitives";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import { formatCurrency, formatDateTimeBR } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Dashboard",
};

interface RecentProductRow {
  id: string;
  title: string;
  promo_price: number | null;
  original_price: number | null;
  status: string;
  created_at: string;
  marketplaces: { name: string } | null;
}

interface RecentJobRow {
  id: string;
  status: string;
  caption: string;
  scheduled_for: string | null;
  published_at: string | null;
  created_at: string;
  products: { title: string } | null;
  social_channels: { name: string } | null;
}

interface RecentLogRow {
  id: string;
  level: string;
  event_type: string;
  message: string;
  created_at: string;
}

const JOB_STATUS_LABELS: Record<
  string,
  { label: string; tone: "neutral" | "success" | "warning" | "danger" | "info" }
> = {
  draft: { label: "Rascunho", tone: "neutral" },
  pending_approval: { label: "Aguardando aprovação", tone: "warning" },
  approved: { label: "Aprovada", tone: "info" },
  scheduled: { label: "Agendada", tone: "info" },
  publishing: { label: "Publicando", tone: "info" },
  published: { label: "Publicada", tone: "success" },
  failed: { label: "Com erro", tone: "danger" },
  rejected: { label: "Rejeitada", tone: "danger" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

export default async function DashboardPage() {
  const { supabase, userId, brand } = await requireAuthenticatedWorkspace();

  const [
    productsCountRes,
    publishedCountRes,
    pendingCountRes,
    failedCountRes,
    clicksRes,
    recentProductsRes,
    recentPublicationsRes,
    pendingApprovalRes,
    recentLogsRes,
  ] = await Promise.all([
    supabase
      .from("products")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId),
    supabase
      .from("publication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "published"),
    supabase
      .from("publication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .in("status", ["draft", "pending_approval", "approved", "scheduled"]),
    supabase
      .from("publication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("status", "failed"),
    supabase.from("affiliate_links").select("clicks_count").eq("user_id", userId),
    supabase
      .from("products")
      .select("id, title, promo_price, original_price, status, created_at, marketplaces(name)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("publication_jobs")
      .select(
        "id, status, caption, scheduled_for, published_at, created_at, products(title), social_channels(name)"
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("publication_jobs")
      .select(
        "id, status, caption, scheduled_for, published_at, created_at, products(title), social_channels(name)"
      )
      .eq("user_id", userId)
      .eq("status", "pending_approval")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("publication_logs")
      .select("id, level, event_type, message, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(6),
  ]);

  const productsCount = productsCountRes.count ?? 0;
  const publishedCount = publishedCountRes.count ?? 0;
  const pendingCount = pendingCountRes.count ?? 0;
  const failedCount = failedCountRes.count ?? 0;
  const totalClicks = (clicksRes.data ?? []).reduce(
    (sum, item) => sum + Number((item as { clicks_count: number | null }).clicks_count ?? 0),
    0
  );

  const recentProducts = (recentProductsRes.data ?? []) as unknown as RecentProductRow[];
  const recentPublications = (recentPublicationsRes.data ?? []) as unknown as RecentJobRow[];
  const pendingApprovals = (pendingApprovalRes.data ?? []) as unknown as RecentJobRow[];
  const recentLogs = (recentLogsRes.data ?? []) as unknown as RecentLogRow[];

  const kpis = [
    {
      label: "Produtos cadastrados",
      value: productsCount,
      icon: Package,
      href: "/produtos",
      accent: "text-slate-700 bg-slate-100",
    },
    {
      label: "Publicações realizadas",
      value: publishedCount,
      icon: CheckCircle2,
      href: "/calendario",
      accent: "text-emerald-700 bg-emerald-50",
    },
    {
      label: "Publicações pendentes",
      value: pendingCount,
      icon: Clock,
      href: "/aprovacao",
      accent: "text-amber-700 bg-amber-50",
    },
    {
      label: "Publicações com erro",
      value: failedCount,
      icon: AlertCircle,
      href: "/aprovacao",
      accent: "text-red-700 bg-red-50",
    },
    {
      label: "Cliques registrados",
      value: totalClicks,
      icon: MousePointerClick,
      href: "/produtos",
      accent: "text-sky-700 bg-sky-50",
    },
  ];

  return (
    <div>
      <PageHeader
        title={`Visão geral — ${brand.profileName}`}
        description="Acompanhe indicadores reais de produtos, fila de aprovação, publicações e cliques."
        actions={
          <>
            <Link
              href="/configuracoes"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition hover:bg-slate-50"
            >
              <Settings className="h-4 w-4" />
              Identidade visual
            </Link>
            <Link
              href="/produtos/novo"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground shadow-sm transition hover:opacity-90"
            >
              <PlusCircle className="h-4 w-4" />
              Novo achadinho
            </Link>
          </>
        }
      />

      {/* 5 Cards obrigatórios (sempre com dados reais do PostgreSQL) */}
      <section className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link key={kpi.label} href={kpi.href} className="group block">
              <Card className="h-full transition group-hover:border-slate-300 group-hover:shadow-md">
                <CardContent className="flex items-start justify-between p-5">
                  <div>
                    <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                    <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900">
                      {kpi.value.toLocaleString("pt-BR")}
                    </p>
                  </div>
                  <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${kpi.accent}`}>
                    <Icon className="h-4 w-4" />
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </section>

      {/* 4 Áreas obrigatórias do Dashboard */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. Últimos produtos */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Últimos produtos</CardTitle>
              <CardDescription>Achadinhos cadastrados recentemente na sua conta</CardDescription>
            </div>
            <Link href="/produtos" className="text-xs font-medium text-slate-600 hover:text-slate-900">
              Ver todos
            </Link>
          </CardHeader>
          <CardContent>
            {recentProducts.length === 0 ? (
              <EmptyState
                compact
                icon={<Package className="h-5 w-5" />}
                title="Nenhum produto cadastrado"
                description="Cadastre seu primeiro achadinho com link de afiliado para começar."
                action={
                  <Link
                    href="/produtos/novo"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-primary px-3.5 text-xs font-medium text-brand-primary-foreground"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    Cadastrar achadinho
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentProducts.map((product) => (
                  <li key={product.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">{product.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {product.marketplaces?.name ?? "Marketplace"} · {formatDateTimeBR(product.created_at)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-semibold text-slate-900">
                        {formatCurrency(product.promo_price ?? product.original_price)}
                      </p>
                      <Badge tone={product.status === "active" ? "success" : "neutral"}>
                        {product.status}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* 2. Últimas publicações */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Últimas publicações</CardTitle>
              <CardDescription>Histórico recente de envios e agendamentos por canal</CardDescription>
            </div>
            <Link href="/calendario" className="text-xs font-medium text-slate-600 hover:text-slate-900">
              Abrir calendário
            </Link>
          </CardHeader>
          <CardContent>
            {recentPublications.length === 0 ? (
              <EmptyState
                compact
                icon={<Send className="h-5 w-5" />}
                title="Nenhuma publicação registrada"
                description="Quando você criar rascunhos ou aprovar ofertas para seus canais, elas aparecerão aqui."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentPublications.map((job) => {
                  const statusMeta = JOB_STATUS_LABELS[job.status] ?? {
                    label: job.status,
                    tone: "neutral" as const,
                  };
                  return (
                    <li key={job.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {job.products?.title ?? "Oferta"}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {job.social_channels?.name ?? "Canal"} · {formatDateTimeBR(job.created_at)}
                        </p>
                      </div>
                      <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* 3. Ofertas aguardando aprovação */}
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Ofertas aguardando aprovação</CardTitle>
              <CardDescription>Itens pendentes de revisão humana antes de publicar</CardDescription>
            </div>
            <Link href="/aprovacao" className="text-xs font-medium text-slate-600 hover:text-slate-900">
              Ir para aprovação
            </Link>
          </CardHeader>
          <CardContent>
            {pendingApprovals.length === 0 ? (
              <EmptyState
                compact
                icon={<CheckSquare className="h-5 w-5" />}
                title="Fila de aprovação vazia"
                description="Não há ofertas pendentes de aprovação no momento."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {pendingApprovals.map((job) => (
                  <li key={job.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {job.products?.title ?? "Oferta pendente"}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {job.social_channels?.name ?? "Canal"} · {job.caption}
                      </p>
                    </div>
                    <Link
                      href="/aprovacao"
                      className="shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Revisar
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* 4. Atividade recente */}
        <Card>
          <CardHeader>
            <CardTitle>Atividade recente</CardTitle>
            <CardDescription>Registro real de eventos e auditoria da conta</CardDescription>
          </CardHeader>
          <CardContent>
            {recentLogs.length === 0 ? (
              <EmptyState
                compact
                icon={<Activity className="h-5 w-5" />}
                title="Sem atividade registrada ainda"
                description="Ações como cadastro de achadinhos, aprovações e atualizações de configurações ficam registradas aqui."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentLogs.map((log) => (
                  <li key={log.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-800">{log.message}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                        {log.event_type} · {formatDateTimeBR(log.created_at)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        log.level === "error"
                          ? "danger"
                          : log.level === "warning"
                            ? "warning"
                            : "neutral"
                      }
                    >
                      {log.level}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
