"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Bot,
  Check,
  Cpu,
  DollarSign,
  FileSpreadsheet,
  Info,
  Loader2,
  MousePointerClick,
  Package,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Sparkles,
  Store,
  TrendingUp,
  X,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  Select,
} from "@/components/ui/primitives";
import { AnalyticsEvolutionChart } from "@/components/analytics-evolution-chart";
import { ReportImporter } from "@/components/report-importer";
import {
  createManualFinancialRecordAction,
  recordManualChannelMetricsAction,
  refreshRecommendationsAction,
  updateCommissionStatusAction,
  updateRecommendationStatusAction,
} from "@/app/(app)/relatorios/actions";
import {
  buildEvolutionSeries,
  computeCommissionProjection,
  computeExecutiveKpis,
  MARKETPLACE_METRIC_DEFINITIONS,
  resolvePeriodRange,
} from "@/lib/analytics/metrics";
import { getClickTrackingPolicy } from "@/lib/analytics/click-policy";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import { formatCurrency } from "@/lib/utils";
import type { AiUsageLog, Marketplace } from "@/types/database";
import type {
  AffiliateCommissionRow,
  AffiliateSaleRow,
  AiInsightRow,
  AiRecommendationRow,
  AnalyticsEventRow,
  AnalyticsPeriodKey,
  ChannelFormatKey,
  ChannelInsightRow,
  CommissionStatus,
  ReportImportRow,
} from "@/types/analytics";

export interface AnalyticsProductRow {
  id: string;
  title: string;
  category: string | null;
  marketplace_id: string;
  promo_price: number | null;
  original_price: number | null;
  status: string;
  last_synced_at: string;
  clicks_count: number;
  last_published_at: string | null;
}

const PRESET_QUESTIONS = [
  "Qual produto gerou mais comissão neste mês?",
  "Qual marketplace trouxe mais vendas?",
  "Quais produtos tiveram mais cliques e nenhuma venda atribuída?",
  "Qual publicação teve melhor desempenho?",
  "Qual categoria está crescendo?",
  "O que devo divulgar hoje?",
  "Onde estou perdendo oportunidades?",
];

const FORMAT_LABELS: Record<ChannelFormatKey, string> = {
  instagram_feed: "Instagram Feed",
  instagram_stories: "Instagram Stories",
  instagram_reels: "Instagram Reels",
  whatsapp_status: "WhatsApp Status",
  whatsapp_group: "WhatsApp Grupos",
  whatsapp_individual: "WhatsApp Individual",
};

export function IntelligenceCenter(props: {
  marketplaces: Marketplace[];
  products: AnalyticsProductRow[];
  publicationsCountByDate: Array<{ published_at: string }>;
  sales: AffiliateSaleRow[];
  commissions: AffiliateCommissionRow[];
  events: AnalyticsEventRow[];
  channelInsights: ChannelInsightRow[];
  imports: ReportImportRow[];
  aiInsights: AiInsightRow[];
  recommendations: AiRecommendationRow[];
  aiUsageLogs: AiUsageLog[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<
    "executive" | "marketplaces" | "products" | "channels" | "financial" | "import" | "consultant"
  >("executive");
  const [periodKey, setPeriodKey] = useState<AnalyticsPeriodKey>("last_30d");
  const [customStart, setCustomStart] = useState(
    new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10)
  );
  const [customEnd, setCustomEnd] = useState(new Date().toISOString().slice(0, 10));
  const [productSort, setProductSort] = useState<
    "clicks" | "sales" | "commission" | "conversion" | "amount" | "recent"
  >("commission");
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Estado financeiro manual
  const [finMktId, setFinMktId] = useState(props.marketplaces[0]?.id ?? "");
  const [finProdId, setFinProdId] = useState("");
  const [finTitle, setFinTitle] = useState("");
  const [finDate, setFinDate] = useState(new Date().toISOString().slice(0, 10));
  const [finSaleAmt, setFinSaleAmt] = useState("");
  const [finCommAmt, setFinCommAmt] = useState("");
  const [finStatus, setFinStatus] = useState<CommissionStatus>("pending");

  // Estado métricas manuais de canal
  const [chFormat, setChFormat] = useState<ChannelFormatKey>("instagram_feed");
  const [chDate, setChDate] = useState(new Date().toISOString().slice(0, 10));
  const [chReach, setChReach] = useState("");
  const [chImpressions, setChImpressions] = useState("");
  const [chLikes, setChLikes] = useState("");
  const [chShares, setChShares] = useState("");
  const [chClicks, setChClicks] = useState("");
  const [syncingIg, setSyncingIg] = useState(false);

  // Estado Consultor IA
  const [question, setQuestion] = useState("");
  const [askingAi, setAskingAi] = useState(false);
  const [latestConsultant, setLatestConsultant] = useState<AiInsightRow | null>(
    props.aiInsights[0] ?? null
  );

  const range = useMemo(
    () => resolvePeriodRange(periodKey, customStart, customEnd),
    [periodKey, customStart, customEnd]
  );

  const mktMap = useMemo(
    () => new Map(props.marketplaces.map((m) => [m.id, m])),
    [props.marketplaces]
  );

  // Filtra dados reais pelo período selecionado
  const periodSales = useMemo(
    () =>
      props.sales.filter(
        (s) => s.sale_date >= range.startIso && s.sale_date <= range.endIso
      ),
    [props.sales, range]
  );
  const periodComms = useMemo(
    () =>
      props.commissions.filter(
        (c) => c.sale_date >= range.startIso && c.sale_date <= range.endIso
      ),
    [props.commissions, range]
  );
  const periodEvents = useMemo(
    () =>
      props.events.filter(
        (e) => e.occurred_at >= range.startIso && e.occurred_at <= range.endIso
      ),
    [props.events, range]
  );
  const periodPubsCount = useMemo(
    () =>
      props.publicationsCountByDate.filter(
        (p) => p.published_at >= range.startIso && p.published_at <= range.endIso
      ).length,
    [props.publicationsCountByDate, range]
  );
  const periodChannelInsights = useMemo(
    () =>
      props.channelInsights.filter(
        (ci) => ci.metric_date >= range.startDate && ci.metric_date <= range.endDate
      ),
    [props.channelInsights, range]
  );

  const totalClicks = useMemo(() => {
    const eventClicks = periodEvents
      .filter((e) => e.event_type === "click" || e.event_type === "report_click_sync")
      .reduce((sum, e) => sum + Number(e.event_count ?? 1), 0);
    if (eventClicks > 0) return eventClicks;
    return props.products.reduce((sum, p) => sum + Number(p.clicks_count ?? 0), 0);
  }, [periodEvents, props.products]);

  const kpis = useMemo(
    () =>
      computeExecutiveKpis({
        productsPromoted: props.products.length,
        publicationsCompleted: periodPubsCount,
        totalClicks,
        sales: periodSales,
        commissions: periodComms,
      }),
    [props.products.length, periodPubsCount, totalClicks, periodSales, periodComms]
  );

  const clicksByDate = useMemo(
    () =>
      periodEvents
        .filter((e) => e.event_type === "click" || e.event_type === "report_click_sync")
        .map((e) => ({ date: e.occurred_at, count: Number(e.event_count ?? 1) })),
    [periodEvents]
  );

  const dailySeries = useMemo(
    () =>
      buildEvolutionSeries({
        granularity: "daily",
        clicksByDate,
        sales: periodSales,
        commissions: periodComms,
      }),
    [clicksByDate, periodSales, periodComms]
  );
  const weeklySeries = useMemo(
    () =>
      buildEvolutionSeries({
        granularity: "weekly",
        clicksByDate,
        sales: periodSales,
        commissions: periodComms,
      }),
    [clicksByDate, periodSales, periodComms]
  );
  const monthlySeries = useMemo(
    () =>
      buildEvolutionSeries({
        granularity: "monthly",
        clicksByDate,
        sales: periodSales,
        commissions: periodComms,
      }),
    [clicksByDate, periodSales, periodComms]
  );

  const projection = useMemo(
    () => computeCommissionProjection(props.commissions),
    [props.commissions]
  );

  // Ranking de produtos
  const rankedProducts = useMemo(() => {
    const rows = props.products.map((p) => {
      const pSales = periodSales.filter(
        (s) => s.product_id === p.id && s.sale_status !== "cancelled" && s.sale_status !== "refunded"
      );
      const pComms = periodComms.filter((c) => c.product_id === p.id && c.status !== "cancelled");
      const salesCount = pSales.length;
      const salesAmount = pSales.reduce((acc, s) => acc + Number(s.order_amount ?? 0), 0);
      const commissionTotal = pComms.reduce((acc, c) => acc + Number(c.commission_amount ?? 0), 0);
      const conversion =
        p.clicks_count > 0 && salesCount > 0
          ? Number(((salesCount / p.clicks_count) * 100).toFixed(2))
          : null;
      return { ...p, salesCount, salesAmount, commissionTotal, conversion };
    });

    return rows.sort((a, b) => {
      if (productSort === "clicks") return b.clicks_count - a.clicks_count;
      if (productSort === "sales") return b.salesCount - a.salesCount;
      if (productSort === "amount") return b.salesAmount - a.salesAmount;
      if (productSort === "conversion") return (b.conversion ?? -1) - (a.conversion ?? -1);
      if (productSort === "recent") {
        return (b.last_published_at ?? "").localeCompare(a.last_published_at ?? "");
      }
      return b.commissionTotal - a.commissionTotal;
    });
  }, [props.products, periodSales, periodComms, productSort]);

  async function handleAskConsultant(
    mode: "daily" | "weekly" | "monthly" | "qa",
    customQ?: string
  ) {
    setAskingAi(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/analytics/consultant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          period: periodKey,
          start: customStart,
          end: customEnd,
          question: customQ ?? question,
        }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        cached?: boolean;
        insight?: AiInsightRow;
        message?: string;
      };
      if (!data.ok || !data.insight) {
        setFeedback({ ok: false, message: data.message ?? "Erro no Consultor Inteligente." });
        return;
      }
      setLatestConsultant(data.insight);
      setFeedback({
        ok: true,
        message: data.cached
          ? "Análise carregada do cache (0 tokens consumidos)."
          : "Análise concluída com base nos dados reais do período!",
      });
      router.refresh();
    } finally {
      setAskingAi(false);
    }
  }

  async function handleSyncInstagramInsights() {
    setSyncingIg(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/analytics/instagram-sync", { method: "POST" });
      const data = (await res.json()) as { ok: boolean; message: string };
      setFeedback({ ok: data.ok, message: data.message });
      router.refresh();
    } finally {
      setSyncingIg(false);
    }
  }

  function handleManualFinancialSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const chosenProd = props.products.find((p) => p.id === finProdId);
    startTransition(async () => {
      const res = await createManualFinancialRecordAction({
        marketplace_id: finMktId,
        product_id: finProdId || null,
        product_title: finTitle || chosenProd?.title || "Produto",
        sale_date: finDate,
        approval_date: "",
        payment_date: "",
        sale_amount: Number(finSaleAmt.replace(",", ".")) || 0,
        commission_amount: Number(finCommAmt.replace(",", ".")) || 0,
        status: finStatus,
        notes: "",
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setFinTitle("");
        setFinSaleAmt("");
        setFinCommAmt("");
      }
    });
  }

  function handleManualChannelSubmit(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v));
    startTransition(async () => {
      const res = await recordManualChannelMetricsAction({
        format_key: chFormat,
        metric_date: chDate,
        reach: numOrNull(chReach),
        impressions: numOrNull(chImpressions),
        views: null,
        likes: numOrNull(chLikes),
        comments: null,
        shares: numOrNull(chShares),
        saves: null,
        clicks: numOrNull(chClicks),
        attributed_sales: null,
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setChReach("");
        setChImpressions("");
        setChLikes("");
        setChShares("");
        setChClicks("");
      }
    });
  }

  const aiTotalCost = props.aiUsageLogs.reduce(
    (s, l) => s + Number(l.estimated_cost_usd ?? 0),
    0
  );

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {/* Barra global de período + abas */}
      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <div>
                <Label className="mb-1">Período de análise</Label>
                <Select
                  value={periodKey}
                  onChange={(e) => setPeriodKey(e.target.value as AnalyticsPeriodKey)}
                  className="h-9 w-48 text-xs"
                >
                  <option value="today">Hoje</option>
                  <option value="last_7d">Últimos 7 dias</option>
                  <option value="last_30d">Últimos 30 dias</option>
                  <option value="this_month">Este mês</option>
                  <option value="last_month">Mês anterior</option>
                  <option value="custom">Período personalizado</option>
                </Select>
              </div>
              {periodKey === "custom" ? (
                <>
                  <div>
                    <Label className="mb-1">Início</Label>
                    <Input
                      type="date"
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                  <div>
                    <Label className="mb-1">Fim</Label>
                    <Input
                      type="date"
                      value={customEnd}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>
                </>
              ) : null}
            </div>
            <Badge tone="neutral">
              Janela ativa: {range.startDate} a {range.endDate} (America/Sao_Paulo)
            </Badge>
          </div>

          <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
            {(
              [
                { key: "executive", label: "Dashboard Executivo", icon: BarChart3 },
                { key: "marketplaces", label: "Marketplaces", icon: Store },
                { key: "products", label: "Produtos", icon: Package },
                { key: "channels", label: "Canais & Posts", icon: Radio },
                { key: "financial", label: "Financeiro", icon: DollarSign },
                { key: "import", label: "Importar & Exportar", icon: FileSpreadsheet },
                { key: "consultant", label: "Consultor IA & Ações", icon: Bot },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    tab === item.key
                      ? "bg-brand-primary text-brand-primary-foreground"
                      : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* ================= ABA 1: DASHBOARD EXECUTIVO ================= */}
      {tab === "executive" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {[
              { label: "Produtos divulgados", value: kpis.productsPromoted.toLocaleString("pt-BR") },
              { label: "Publicações realizadas", value: kpis.publicationsCompleted.toLocaleString("pt-BR") },
              { label: "Cliques registrados", value: kpis.totalClicks.toLocaleString("pt-BR") },
              { label: "Vendas atribuídas", value: kpis.attributedSalesCount.toLocaleString("pt-BR") },
              { label: "Valor vendido atribuído", value: formatCurrency(kpis.attributedSalesAmount) },
              { label: "Comissões estimadas*", value: formatCurrency(kpis.estimatedCommissions) },
              { label: "Comissões aprovadas", value: formatCurrency(kpis.approvedCommissions) },
              { label: "Comissões pagas", value: formatCurrency(kpis.paidCommissions) },
              {
                label: "Taxa de conversão",
                value: kpis.conversionRate !== null ? `${kpis.conversionRate}%` : "Insuficiente",
              },
              {
                label: "Ticket médio",
                value: kpis.averageTicket !== null ? formatCurrency(kpis.averageTicket) : "Insuficiente",
              },
            ].map((card) => (
              <Card key={card.label}>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium text-slate-500">{card.label}</p>
                  <p className="mt-1.5 text-lg font-bold text-slate-900">{card.value}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Alert tone="info" title="Transparência de indicadores (zero dados fictícios)">
            *Comissões <strong>estimadas</strong> não são valores garantidos nem recebidos. Para
            alimentar vendas e comissões reais, importe os relatórios oficiais CSV/XLSX na aba{" "}
            <strong>Importar &amp; Exportar</strong> ou faça lançamentos manuais na aba{" "}
            <strong>Financeiro</strong>.
          </Alert>

          <Card>
            <CardHeader>
              <CardTitle>Evolução de desempenho ({range.label})</CardTitle>
              <CardDescription>Gráficos diário, semanal e mensal com dados reais</CardDescription>
            </CardHeader>
            <CardContent>
              <AnalyticsEvolutionChart
                daily={dailySeries}
                weekly={weeklySeries}
                monthly={monthlySeries}
              />
            </CardContent>
          </Card>

          {/* Resumo de consumo de IA preservado das Fases 2–4 */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-slate-600" />
                <CardTitle>Consumo consolidado de Inteligência Artificial</CardTitle>
              </div>
              <CardDescription>
                {props.aiUsageLogs.length} chamada(s) auditadas · Custo total estimado: US${" "}
                {aiTotalCost.toFixed(6)}
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      ) : null}

      {/* ================= ABA 2: RESULTADOS POR MARKETPLACE ================= */}
      {tab === "marketplaces" ? (
        <div className="space-y-6">
          <Alert tone="warning" title="Diferenças metodológicas entre marketplaces">
            Cada programa de afiliados possui janela de atribuição e momento de contabilização
            próprios (ex.: Amazon contabiliza itens enviados; Shopee e Mercado Livre exibem
            estimativas na criação do pedido). Compare lado a lado considerando as notas abaixo.
          </Alert>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {props.marketplaces.map((mkt) => {
              const mSales = periodSales.filter((s) => s.marketplace_id === mkt.id);
              const mValidSales = mSales.filter(
                (s) => s.sale_status !== "cancelled" && s.sale_status !== "refunded"
              );
              const mComms = periodComms.filter((c) => c.marketplace_id === mkt.id);
              const mClicks = props.products
                .filter((p) => p.marketplace_id === mkt.id)
                .reduce((acc, p) => acc + p.clicks_count, 0);
              const sumStatus = (st: CommissionStatus) =>
                mComms
                  .filter((c) => c.status === st)
                  .reduce((acc, c) => acc + Number(c.commission_amount), 0);
              const def =
                mkt.slug === "mercadolivre" || mkt.slug === "shopee" || mkt.slug === "amazon"
                  ? MARKETPLACE_METRIC_DEFINITIONS[mkt.slug]
                  : null;
              const clickPolicy = getClickTrackingPolicy(mkt.slug);

              return (
                <Card key={mkt.id}>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle>{mkt.name}</CardTitle>
                      <Badge tone={clickPolicy.directRedirectAllowed ? "info" : "warning"}>
                        {clickPolicy.directRedirectAllowed
                          ? "Tracking permitido"
                          : "Somente relatório oficial"}
                      </Badge>
                    </div>
                    <CardDescription>{def?.attributionWindow ?? mkt.code}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Cliques</span>
                      <strong>{mClicks}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Pedidos válidos</span>
                      <strong>{mValidSales.length}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Valor vendido</span>
                      <strong>
                        {formatCurrency(
                          mValidSales.reduce((a, s) => a + Number(s.order_amount), 0)
                        )}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Comissão estimada</span>
                      <span>{formatCurrency(sumStatus("estimated") + sumStatus("pending"))}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Comissão aprovada</span>
                      <span className="font-medium text-sky-700">
                        {formatCurrency(sumStatus("approved"))}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Comissão cancelada</span>
                      <span className="text-red-600">{formatCurrency(sumStatus("cancelled"))}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-100 pt-2">
                      <span className="font-semibold text-slate-700">Comissão paga</span>
                      <strong className="text-emerald-700">
                        {formatCurrency(sumStatus("paid"))}
                      </strong>
                    </div>
                    {def ? (
                      <p className="rounded-lg bg-slate-50 p-2 text-[11px] text-slate-500">
                        <Info className="mr-1 inline h-3 w-3" />
                        {def.compatibilityNote}
                      </p>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* ================= ABA 3: DESEMPENHO DE PRODUTOS ================= */}
      {tab === "products" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Label>Ordenar ranking por:</Label>
              <Select
                value={productSort}
                onChange={(e) =>
                  setProductSort(
                    e.target.value as
                      | "clicks"
                      | "sales"
                      | "commission"
                      | "conversion"
                      | "amount"
                      | "recent"
                  )
                }
                className="h-9 w-56 text-xs"
              >
                <option value="commission">Maior comissão</option>
                <option value="clicks">Maior quantidade de cliques</option>
                <option value="sales">Maior quantidade de vendas</option>
                <option value="amount">Maior valor vendido</option>
                <option value="conversion">Melhor conversão</option>
                <option value="recent">Melhor desempenho recente</option>
              </Select>
            </div>
            {compareIds.length >= 2 ? (
              <Badge tone="brand">{compareIds.length} produto(s) selecionados para comparação</Badge>
            ) : null}
          </div>

          {compareIds.length >= 2 ? (
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Comparativo lado a lado</CardTitle>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setCompareIds([])}
                >
                  Limpar seleção
                </Button>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-500">
                      <th className="py-2 pr-4">Produto</th>
                      <th className="py-2 pr-4">Marketplace</th>
                      <th className="py-2 pr-4">Cliques</th>
                      <th className="py-2 pr-4">Vendas</th>
                      <th className="py-2 pr-4">Comissão</th>
                      <th className="py-2">Conversão</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rankedProducts
                      .filter((p) => compareIds.includes(p.id))
                      .map((p) => (
                        <tr key={p.id}>
                          <td className="py-2 pr-4 font-medium">{p.title}</td>
                          <td className="py-2 pr-4">{mktMap.get(p.marketplace_id)?.name}</td>
                          <td className="py-2 pr-4">{p.clicks_count}</td>
                          <td className="py-2 pr-4">{p.salesCount}</td>
                          <td className="py-2 pr-4 font-semibold">
                            {formatCurrency(p.commissionTotal)}
                          </td>
                          <td className="py-2">
                            {p.conversion !== null ? `${p.conversion}%` : "—"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          ) : null}

          {rankedProducts.length === 0 ? (
            <EmptyState
              icon={<Package className="h-6 w-6" />}
              title="Nenhum produto cadastrado para ranquear"
              description="Cadastre produtos e registre cliques ou vendas atribuídas para visualizar o ranking."
            />
          ) : (
            <Card>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-[11px] text-slate-500">
                      <th className="px-4 py-3">Comparar</th>
                      <th className="px-4 py-3">Produto</th>
                      <th className="px-4 py-3">Marketplace</th>
                      <th className="px-4 py-3">Preço</th>
                      <th className="px-4 py-3">Cliques</th>
                      <th className="px-4 py-3">Vendas</th>
                      <th className="px-4 py-3">Comissão</th>
                      <th className="px-4 py-3">Última divulgação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rankedProducts.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={compareIds.includes(p.id)}
                            onChange={(e) =>
                              setCompareIds((prev) =>
                                e.target.checked
                                  ? [...prev, p.id]
                                  : prev.filter((id) => id !== p.id)
                              )
                            }
                            aria-label={`Comparar ${p.title}`}
                          />
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">{p.title}</td>
                        <td className="px-4 py-3">{mktMap.get(p.marketplace_id)?.name ?? "—"}</td>
                        <td className="px-4 py-3">
                          {formatCurrency(p.promo_price ?? p.original_price)}
                        </td>
                        <td className="px-4 py-3">{p.clicks_count}</td>
                        <td className="px-4 py-3">{p.salesCount}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-700">
                          {formatCurrency(p.commissionTotal)}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {formatSaoPauloDateTime(p.last_published_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
        </div>
      ) : null}

      {/* ================= ABA 4: CANAIS E PUBLICAÇÕES ================= */}
      {tab === "channels" ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Alert tone="info" className="flex-1">
              Métricas diferenciadas por origem: <strong>API oficial</strong> (Meta Graph API),{" "}
              <strong>Sistema</strong> (cliques autorizados) e <strong>Manual</strong>. Nenhuma
              venda é atribuída a um post sem evidência real.
            </Alert>
            <Button
              type="button"
              size="sm"
              disabled={syncingIg}
              onClick={handleSyncInstagramInsights}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingIg ? "animate-spin" : ""}`} />
              Sincronizar Instagram Insights
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {(Object.keys(FORMAT_LABELS) as ChannelFormatKey[]).map((fmt) => {
              const items = periodChannelInsights.filter((i) => i.format_key === fmt);
              const sum = (field: "reach" | "impressions" | "likes" | "shares" | "clicks") =>
                items.reduce((acc, i) => acc + Number(i[field] ?? 0), 0);
              const origins = Array.from(new Set(items.map((i) => i.metric_origin)));

              return (
                <Card key={fmt}>
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="text-sm">{FORMAT_LABELS[fmt]}</CardTitle>
                      <Badge tone={items.length > 0 ? "info" : "neutral"}>
                        {origins.length > 0 ? origins.join(", ") : "Indisponível"}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-1.5 text-xs">
                    {items.length === 0 ? (
                      <p className="text-slate-500">Sem métricas registradas neste período.</p>
                    ) : (
                      <>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Alcance</span>
                          <strong>{sum("reach")}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Impressões</span>
                          <strong>{sum("impressions")}</strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Curtidas / Compart.</span>
                          <strong>
                            {sum("likes")} / {sum("shares")}
                          </strong>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Cliques</span>
                          <strong>{sum("clicks")}</strong>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Registrar métricas manuais de canal/publicação</CardTitle>
              <CardDescription>
                Útil para WhatsApp Status, Grupos ou métricas conferidas manualmente no app
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleManualChannelSubmit}
                className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8"
              >
                <div className="col-span-2">
                  <Label className="mb-1">Formato</Label>
                  <Select
                    value={chFormat}
                    onChange={(e) => setChFormat(e.target.value as ChannelFormatKey)}
                  >
                    {(Object.keys(FORMAT_LABELS) as ChannelFormatKey[]).map((k) => (
                      <option key={k} value={k}>
                        {FORMAT_LABELS[k]}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label className="mb-1">Data</Label>
                  <Input type="date" value={chDate} onChange={(e) => setChDate(e.target.value)} />
                </div>
                <div>
                  <Label className="mb-1">Alcance</Label>
                  <Input value={chReach} onChange={(e) => setChReach(e.target.value)} placeholder="0" />
                </div>
                <div>
                  <Label className="mb-1">Impressões</Label>
                  <Input
                    value={chImpressions}
                    onChange={(e) => setChImpressions(e.target.value)}
                    placeholder="0"
                  />
                </div>
                <div>
                  <Label className="mb-1">Curtidas</Label>
                  <Input value={chLikes} onChange={(e) => setChLikes(e.target.value)} placeholder="0" />
                </div>
                <div>
                  <Label className="mb-1">Cliques</Label>
                  <Input value={chClicks} onChange={(e) => setChClicks(e.target.value)} placeholder="0" />
                </div>
                <div className="flex items-end">
                  <Button type="submit" size="sm" className="w-full" disabled={isPending}>
                    <Plus className="h-3.5 w-3.5" />
                    Salvar
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* ================= ABA 5: FINANCEIRO DE COMISSÕES ================= */}
      {tab === "financial" ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { label: "Estimadas*", val: kpis.estimatedCommissions, cls: "text-slate-800" },
              { label: "Pendentes", val: kpis.pendingCommissions, cls: "text-amber-700" },
              { label: "Aprovadas", val: kpis.approvedCommissions, cls: "text-sky-700" },
              { label: "Pagas (recebidas)", val: kpis.paidCommissions, cls: "text-emerald-700" },
              { label: "Canceladas", val: kpis.cancelledCommissions, cls: "text-red-600" },
            ].map((c) => (
              <Card key={c.label}>
                <CardContent className="p-4">
                  <p className="text-[11px] font-medium text-slate-500">{c.label}</p>
                  <p className={`mt-1.5 text-lg font-bold ${c.cls}`}>{formatCurrency(c.val)}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <Alert tone="info" title="Projeção mensal estimada (não garantida)">
            {projection.available && projection.projectedMonthlyUsdOrBrl !== null ? (
              <p>
                Projeção estimada para 30 dias:{" "}
                <strong>{formatCurrency(projection.projectedMonthlyUsdOrBrl)}</strong>.{" "}
                {projection.disclaimer}
              </p>
            ) : (
              <p>{projection.disclaimer}</p>
            )}
          </Alert>

          <Card>
            <CardHeader>
              <CardTitle>Registrar venda / comissão manualmente</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleManualFinancialSubmit}
                className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-7"
              >
                <Select value={finMktId} onChange={(e) => setFinMktId(e.target.value)}>
                  {props.marketplaces.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
                <Input
                  value={finTitle}
                  onChange={(e) => setFinTitle(e.target.value)}
                  placeholder="Produto *"
                  required
                />
                <Input
                  type="date"
                  value={finDate}
                  onChange={(e) => setFinDate(e.target.value)}
                  required
                />
                <Input
                  value={finSaleAmt}
                  onChange={(e) => setFinSaleAmt(e.target.value)}
                  placeholder="Valor venda (R$)"
                  required
                />
                <Input
                  value={finCommAmt}
                  onChange={(e) => setFinCommAmt(e.target.value)}
                  placeholder="Comissão (R$)"
                  required
                />
                <Select
                  value={finStatus}
                  onChange={(e) => setFinStatus(e.target.value as CommissionStatus)}
                >
                  <option value="estimated">Estimada</option>
                  <option value="pending">Pendente</option>
                  <option value="approved">Aprovada</option>
                  <option value="paid">Paga</option>
                  <option value="cancelled">Cancelada</option>
                </Select>
                <Button type="submit" disabled={isPending}>
                  <Plus className="h-4 w-4" />
                  Lançar
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Histórico financeiro e conciliação ({periodComms.length})</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              {periodComms.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    compact
                    icon={<DollarSign className="h-5 w-5" />}
                    title="Sem comissões registradas neste período"
                    description="Importe o relatório CSV/XLSX do seu programa de afiliados ou registre manualmente acima."
                  />
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-[11px] text-slate-500">
                      <th className="px-4 py-3">Data</th>
                      <th className="px-4 py-3">Marketplace</th>
                      <th className="px-4 py-3">Produto</th>
                      <th className="px-4 py-3">Venda</th>
                      <th className="px-4 py-3">Comissão</th>
                      <th className="px-4 py-3">Origem</th>
                      <th className="px-4 py-3">Conciliar status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {periodComms.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2.5">{c.sale_date.slice(0, 10)}</td>
                        <td className="px-4 py-2.5">{mktMap.get(c.marketplace_id)?.name ?? "—"}</td>
                        <td className="px-4 py-2.5 font-medium">{c.product_title_snapshot ?? "—"}</td>
                        <td className="px-4 py-2.5">{formatCurrency(c.sale_amount)}</td>
                        <td className="px-4 py-2.5 font-semibold text-emerald-700">
                          {formatCurrency(c.commission_amount)}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge tone="neutral">{c.data_origin}</Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          <Select
                            value={c.status}
                            disabled={isPending}
                            onChange={(e) =>
                              startTransition(async () => {
                                const res = await updateCommissionStatusAction(
                                  c.id,
                                  e.target.value as CommissionStatus
                                );
                                setFeedback({ ok: res.ok, message: res.message });
                              })
                            }
                            className="h-8 text-xs"
                          >
                            <option value="estimated">Estimada</option>
                            <option value="pending">Pendente</option>
                            <option value="approved">Aprovada</option>
                            <option value="paid">Paga</option>
                            <option value="cancelled">Cancelada</option>
                          </Select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* ================= ABA 6: IMPORTAR & EXPORTAR ================= */}
      {tab === "import" ? (
        <ReportImporter
          marketplaces={props.marketplaces}
          imports={props.imports}
          periodKey={periodKey}
          customStart={customStart}
          customEnd={customEnd}
        />
      ) : null}

      {/* ================= ABA 7: CONSULTOR INTELIGENTE & RECOMENDAÇÕES ================= */}
      {tab === "consultant" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Consultor IA */}
          <Card className="lg:col-span-7">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Bot className="h-5 w-5 text-slate-700" />
                <CardTitle>Consultor Inteligente (IA)</CardTitle>
              </div>
              <CardDescription>
                Analisa exclusivamente dados reais do período selecionado com cache de 6h e controle
                de orçamento. Nunca inventa resultados.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ["daily", "Resumo diário"],
                    ["weekly", "Resumo semanal"],
                    ["monthly", "Resumo mensal"],
                  ] as const
                ).map(([m, label]) => (
                  <Button
                    key={m}
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={askingAi}
                    onClick={() => handleAskConsultant(m)}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {label}
                  </Button>
                ))}
              </div>

              <div className="flex gap-2">
                <Input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Pergunte sobre comissões, marketplaces, cliques sem venda..."
                />
                <Button
                  type="button"
                  disabled={askingAi || question.trim().length < 4}
                  onClick={() => handleAskConsultant("qa")}
                >
                  {askingAi ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Perguntar
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PRESET_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={askingAi}
                    onClick={() => {
                      setQuestion(q);
                      void handleAskConsultant("qa", q);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {latestConsultant ? (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone="brand">
                      Período: {latestConsultant.period_start} a {latestConsultant.period_end}
                    </Badge>
                    <span className="font-mono text-[10px] text-slate-500">
                      {latestConsultant.model} · US${" "}
                      {Number(latestConsultant.estimated_cost_usd).toFixed(6)}
                    </span>
                  </div>
                  {latestConsultant.question ? (
                    <p className="font-semibold text-slate-900">
                      Pergunta: {latestConsultant.question}
                    </p>
                  ) : null}
                  <p className="leading-relaxed text-slate-800">{latestConsultant.answer_summary}</p>
                  {Array.isArray(latestConsultant.supporting_data?.key_findings) ? (
                    <div>
                      <p className="font-semibold text-slate-800">Dados que sustentam a análise:</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-600">
                        {(latestConsultant.supporting_data.key_findings as string[]).map((f, i) => (
                          <li key={i}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {latestConsultant.limitations ? (
                    <p className="rounded-lg bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      <strong>Limitações:</strong> {latestConsultant.limitations}
                    </p>
                  ) : null}
                </div>
              ) : (
                <EmptyState
                  compact
                  icon={<Bot className="h-5 w-5" />}
                  title="Nenhuma análise do Consultor ainda"
                  description="Clique em um resumo ou faça uma pergunta acima para analisar seus resultados reais."
                />
              )}
            </CardContent>
          </Card>

          {/* Recomendações Automáticas */}
          <Card className="lg:col-span-5">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle>Recomendações automáticas</CardTitle>
                <CardDescription>
                  Ações sugeridas sob aprovação humana (nunca executadas sozinhas)
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await refreshRecommendationsAction();
                    setFeedback({ ok: res.ok, message: res.message });
                  })
                }
              >
                <TrendingUp className="h-3.5 w-3.5" />
                Atualizar
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {props.recommendations.length === 0 ? (
                <EmptyState
                  compact
                  icon={<MousePointerClick className="h-5 w-5" />}
                  title="Sem recomendações pendentes"
                  description="Clique em 'Atualizar' após cadastrar produtos, ofertas ou importar relatórios."
                />
              ) : (
                props.recommendations.map((rec) => (
                  <div
                    key={rec.id}
                    className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-slate-900">{rec.title}</p>
                      <Badge
                        tone={
                          rec.status === "executed"
                            ? "success"
                            : rec.status === "ignored"
                              ? "neutral"
                              : "warning"
                        }
                      >
                        {rec.status === "executed"
                          ? "Executada"
                          : rec.status === "ignored"
                            ? "Ignorada"
                            : "Pendente"}
                      </Badge>
                    </div>
                    <p className="text-slate-600">{rec.description}</p>
                    <p className="text-[11px] font-medium text-slate-800">
                      Ação sugerida: {rec.suggested_action}
                    </p>
                    <div className="flex gap-1.5 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() =>
                          startTransition(async () => {
                            await updateRecommendationStatusAction(rec.id, "executed");
                          })
                        }
                      >
                        <Check className="h-3 w-3 text-emerald-600" />
                        Executada
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() =>
                          startTransition(async () => {
                            await updateRecommendationStatusAction(rec.id, "ignored");
                          })
                        }
                      >
                        <X className="h-3 w-3" />
                        Ignorar
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
