"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Bell,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  Flame,
  Loader2,
  Pause,
  Play,
  Plus,
  Radar,
  RefreshCw,
  Save,
  Settings2,
  Sparkles,
  Star,
  Store,
  Tag,
  Trash2,
  TrendingDown,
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
  Textarea,
} from "@/components/ui/primitives";
import { PriceHistoryChart } from "@/components/price-history-chart";
import {
  addProductMonitoringAction,
  convertOfferToAchadinhoAction,
  createManualOpportunityAction,
  deleteMonitoredKeywordAction,
  deleteProductMonitoringAction,
  markAllRadarAlertsReadAction,
  markRadarAlertReadAction,
  recordMonitoredPriceCheckAction,
  toggleMonitoredKeywordAction,
  toggleProductMonitoringAction,
  updateOfferStatusAction,
  updateRadarSettingsAction,
  upsertMonitoredKeywordAction,
} from "@/app/(app)/radar/actions";
import { analyzePriceHistory } from "@/lib/radar/price-comparator";
import { CLASSIFICATION_LABELS } from "@/lib/radar/scoring";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import { formatCurrency } from "@/lib/utils";
import type { Marketplace } from "@/types/database";
import type {
  CouponItem,
  MarketplaceSource,
  MonitoredKeyword,
  OfferDiscovery,
  OfferScoreRecord,
  PriceHistoryPoint,
  ProductMonitoringItem,
  RadarAlertItem,
  RadarExecutionLog,
  RadarSettings,
} from "@/types/radar";

const CATEGORY_SUGGESTIONS = [
  "Tecnologia",
  "Celulares",
  "Informática",
  "Casa e decoração",
  "Beleza",
  "Eletrodomésticos",
  "Ferramentas",
  "Acessórios",
  "Produtos em tendência",
];

export interface RadarDashboardProps {
  marketplaces: Marketplace[];
  sources: MarketplaceSource[];
  keywords: MonitoredKeyword[];
  offers: OfferDiscovery[];
  scores: OfferScoreRecord[];
  coupons: CouponItem[];
  priceHistory: PriceHistoryPoint[];
  monitoring: ProductMonitoringItem[];
  alerts: RadarAlertItem[];
  executionLogs: RadarExecutionLog[];
  settings: RadarSettings;
  aiMonthSpentUsd: number;
  aiTodayCalls: number;
}

export function RadarDashboard(props: RadarDashboardProps) {
  const router = useRouter();
  const [tab, setTab] = useState<"panel" | "keywords" | "monitoring" | "alerts" | "config">(
    "panel"
  );
  const [isPending, startTransition] = useTransition();
  const [scanning, setScanning] = useState(false);
  const [analyzingOfferId, setAnalyzingOfferId] = useState<string | null>(null);
  const [expandedOfferId, setExpandedOfferId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Filtros do Painel (marketplace, categoria, preço, desconto, pontuação, data)
  const [mktFilter, setMktFilter] = useState("all");
  const [catFilter, setCatFilter] = useState("");
  const [maxPriceFilter, setMaxPriceFilter] = useState("");
  const [minDiscountFilter, setMinDiscountFilter] = useState("");
  const [minScoreFilter, setMinScoreFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Formulário de oportunidade manual
  const [showManualForm, setShowManualForm] = useState(false);
  const [manMktId, setManMktId] = useState(props.marketplaces[0]?.id ?? "");
  const [manTitle, setManTitle] = useState("");
  const [manCategory, setManCategory] = useState("Tecnologia");
  const [manUrl, setManUrl] = useState("");
  const [manAffiliateUrl, setManAffiliateUrl] = useState("");
  const [manPrice, setManPrice] = useState("");
  const [manPrevPrice, setManPrevPrice] = useState("");
  const [manCoupon, setManCoupon] = useState("");
  const [manDescription, setManDescription] = useState("");

  // Formulário de palavra-chave monitorada
  const [kwText, setKwText] = useState("");
  const [kwCategory, setKwCategory] = useState("Tecnologia");
  const [kwMktId, setKwMktId] = useState("all");
  const [kwMaxPrice, setKwMaxPrice] = useState("");
  const [kwMinDiscount, setKwMinDiscount] = useState("15");
  const [kwInterval, setKwInterval] = useState("240");

  // Formulário de monitoramento individual
  const [monMktId, setMonMktId] = useState(props.marketplaces[0]?.id ?? "");
  const [monName, setMonName] = useState("");
  const [monUrl, setMonUrl] = useState("");
  const [monTargetPrice, setMonTargetPrice] = useState("");
  const [monMinDiscount, setMonMinDiscount] = useState("");
  const [monPriceChecks, setMonPriceChecks] = useState<Record<string, string>>({});

  // Configurações editáveis do Radar
  const [cfg, setCfg] = useState<RadarSettings>(props.settings);

  const mktMap = useMemo(
    () => new Map(props.marketplaces.map((m) => [m.id, m])),
    [props.marketplaces]
  );
  const scoreMap = useMemo(
    () => new Map(props.scores.map((s) => [s.offer_discovery_id, s])),
    [props.scores]
  );

  const unreadAlertsCount = useMemo(
    () => props.alerts.filter((a) => !a.is_read).length,
    [props.alerts]
  );

  // Indicadores reais do Painel do Radar (ZERO números fictícios)
  const kpis = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const foundToday = props.offers.filter((o) => o.created_at.slice(0, 10) === todayStr).length;
    const featured = props.offers.filter((o) => o.is_featured).length;
    const biggestDrop = props.offers.reduce(
      (max, o) => Math.max(max, o.discount_percent ?? 0),
      0
    );
    const withCoupons = new Set(
      props.coupons
        .filter((c) => c.is_active && c.offer_discovery_id)
        .map((c) => c.offer_discovery_id!)
    ).size;
    const bestScore = props.scores.reduce((max, s) => Math.max(max, s.total_score), 0);
    const awaitingReview = props.offers.filter(
      (o) => o.status === "new" || o.status === "reviewing"
    ).length;
    const approvedForContent = props.offers.filter(
      (o) => o.status === "approved_for_content" || o.status === "converted"
    ).length;
    const discarded = props.offers.filter((o) => o.status === "discarded").length;

    return {
      foundToday,
      featured,
      biggestDrop,
      withCoupons,
      bestScore,
      awaitingReview,
      approvedForContent,
      discarded,
    };
  }, [props.offers, props.coupons, props.scores]);

  const filteredOffers = useMemo(() => {
    const catQ = catFilter.trim().toLowerCase();
    const maxP = maxPriceFilter ? Number(maxPriceFilter.replace(",", ".")) : null;
    const minD = minDiscountFilter ? Number(minDiscountFilter) : null;
    const minS = minScoreFilter ? Number(minScoreFilter) : null;

    return props.offers
      .filter((offer) => {
        if (mktFilter !== "all" && offer.marketplace_id !== mktFilter) return false;
        if (statusFilter !== "all" && offer.status !== statusFilter) return false;
        if (catQ && !(offer.category?.toLowerCase().includes(catQ) ?? false)) return false;
        if (maxP !== null && Number.isFinite(maxP) && offer.current_price !== null && offer.current_price > maxP) {
          return false;
        }
        if (minD !== null && Number.isFinite(minD) && (offer.discount_percent ?? 0) < minD) {
          return false;
        }
        const sc = scoreMap.get(offer.id)?.total_score ?? 0;
        if (minS !== null && Number.isFinite(minS) && sc < minS) return false;
        if (dateFilter && offer.created_at.slice(0, 10) !== dateFilter) return false;
        return true;
      })
      .sort((a, b) => (scoreMap.get(b.id)?.total_score ?? 0) - (scoreMap.get(a.id)?.total_score ?? 0));
  }, [
    props.offers,
    mktFilter,
    statusFilter,
    catFilter,
    maxPriceFilter,
    minDiscountFilter,
    minScoreFilter,
    dateFilter,
    scoreMap,
  ]);

  async function handleRunScan(keywordId?: string) {
    setScanning(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/radar/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(keywordId ? { keywordId } : {}),
      });
      const data = (await res.json()) as {
        ok: boolean;
        itemsScanned?: number;
        itemsSaved?: number;
        alertsCreated?: number;
        cacheHits?: number;
        notes?: string[];
        message?: string;
      };
      setFeedback({
        ok: data.ok,
        message: data.ok
          ? `Varredura concluída: ${data.itemsScanned ?? 0} analisados, ${data.itemsSaved ?? 0} salvos, ${data.alertsCreated ?? 0} alerta(s), ${data.cacheHits ?? 0} cache hit(s).${
              data.notes?.length ? ` Observações: ${data.notes.join(" | ")}` : ""
            }`
          : data.message ?? "Falha ao executar varredura do Radar.",
      });
      router.refresh();
    } finally {
      setScanning(false);
    }
  }

  async function handleAnalyzeOffer(offerId: string) {
    setAnalyzingOfferId(offerId);
    setFeedback(null);
    try {
      const res = await fetch("/api/radar/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offer_discovery_id: offerId }),
      });
      const data = (await res.json()) as { ok: boolean; message?: string };
      setFeedback({
        ok: data.ok,
        message: data.ok
          ? "Análise inteligente concluída com base exclusivamente nos dados verificados!"
          : data.message ?? "Não foi possível analisar com IA.",
      });
      if (data.ok) {
        setExpandedOfferId(offerId);
        router.refresh();
      }
    } finally {
      setAnalyzingOfferId(null);
    }
  }

  function handleCreateManualOffer(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);
    const cur = manPrice ? Number(manPrice.replace(",", ".")) : null;
    const prev = manPrevPrice ? Number(manPrevPrice.replace(",", ".")) : null;

    startTransition(async () => {
      const res = await createManualOpportunityAction({
        marketplace_id: manMktId,
        title: manTitle,
        description: manDescription,
        category: manCategory,
        original_url: manUrl,
        affiliate_url: manAffiliateUrl || "",
        current_price: cur !== null && Number.isFinite(cur) ? cur : null,
        source_previous_price: prev !== null && Number.isFinite(prev) ? prev : null,
        coupon_code: manCoupon,
        expires_at: "",
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setManTitle("");
        setManUrl("");
        setManAffiliateUrl("");
        setManPrice("");
        setManPrevPrice("");
        setManCoupon("");
        setManDescription("");
        setShowManualForm(false);
      }
    });
  }

  function handleAddKeyword(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await upsertMonitoredKeywordAction({
        marketplace_id: kwMktId === "all" ? null : kwMktId,
        keyword: kwText,
        category: kwCategory,
        max_price: kwMaxPrice ? Number(kwMaxPrice.replace(",", ".")) : null,
        min_discount_percent: kwMinDiscount ? Number(kwMinDiscount) : null,
        only_with_coupon: false,
        sort_preference: "relevance",
        interval_minutes: Number(kwInterval) || 240,
        priority: "normal",
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) setKwText("");
    });
  }

  function handleAddMonitoring(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await addProductMonitoringAction({
        marketplace_id: monMktId,
        product_name: monName,
        product_url: monUrl,
        target_price: monTargetPrice ? Number(monTargetPrice.replace(",", ".")) : null,
        min_discount_percent: monMinDiscount ? Number(monMinDiscount) : null,
        last_observed_price: null,
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setMonName("");
        setMonUrl("");
        setMonTargetPrice("");
        setMonMinDiscount("");
      }
    });
  }

  function handleConvertOffer(offerId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await convertOfferToAchadinhoAction(offerId);
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok && res.data?.productId) {
        router.push(`/estudio?product=${res.data.productId}`);
      }
    });
  }

  function handleSaveRadarSettings(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await updateRadarSettingsAction(cfg);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {/* Abas do Radar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { key: "panel", label: `Painel (${props.offers.length})`, icon: Radar },
              { key: "keywords", label: `Pesquisas (${props.keywords.length})`, icon: Tag },
              { key: "monitoring", label: `Monitoramento (${props.monitoring.length})`, icon: Eye },
              {
                key: "alerts",
                label: `Alertas${unreadAlertsCount > 0 ? ` (${unreadAlertsCount})` : ""}`,
                icon: Bell,
              },
              { key: "config", label: "Pesos, IA & Fontes", icon: Settings2 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
                  tab === item.key
                    ? "bg-brand-primary text-brand-primary-foreground shadow-sm"
                    : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setTab("panel");
              setShowManualForm((v) => !v);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Registrar oferta manual
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={scanning}
            onClick={() => handleRunScan()}
          >
            {scanning ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Varrendo fontes oficiais...
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                Executar Radar agora
              </>
            )}
          </Button>
        </div>
      </div>

      {/* ================= ABA 1: PAINEL E OPORTUNIDADES ================= */}
      {tab === "panel" ? (
        <div className="space-y-6">
          {/* 8 KPIs reais */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Encontradas hoje", value: kpis.foundToday, icon: Radar },
              { label: "Em destaque", value: kpis.featured, icon: Star },
              {
                label: "Maior queda (%)",
                value: kpis.biggestDrop > 0 ? `-${kpis.biggestDrop}%` : "0%",
                icon: TrendingDown,
              },
              { label: "Com cupons", value: kpis.withCoupons, icon: Tag },
              { label: "Melhor pontuação", value: `${kpis.bestScore}/100`, icon: Flame },
              { label: "Aguardando análise", value: kpis.awaitingReview, icon: Eye },
              { label: "Aprovadas / Convertidas", value: kpis.approvedForContent, icon: CheckCircle2 },
              { label: "Descartadas", value: kpis.discarded, icon: X },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label}>
                  <CardContent className="flex items-start justify-between p-4">
                    <div>
                      <p className="text-[11px] font-medium text-slate-500">{item.label}</p>
                      <p className="mt-1.5 text-xl font-bold text-slate-900">{item.value}</p>
                    </div>
                    <Icon className="h-4 w-4 text-slate-400" />
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Última atualização de cada marketplace */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {props.marketplaces.map((mkt) => {
              const src = props.sources.find((s) => s.marketplace_id === mkt.id);
              return (
                <Card key={mkt.id}>
                  <CardContent className="flex items-center justify-between gap-2 p-3.5 text-xs">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-semibold text-slate-900">
                        <Store className="h-3.5 w-3.5 text-slate-500" />
                        {mkt.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Última atualização: {formatSaoPauloDateTime(src?.last_synced_at)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        src?.last_status === "ready"
                          ? "success"
                          : src?.last_status === "error" || src?.last_status === "rate_limited"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {src?.last_status === "ready"
                        ? "API pronta"
                        : src?.last_status === "rate_limited"
                          ? "Limite atingido"
                          : "Sem credencial API"}
                    </Badge>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Formulário rápido para cadastrar oportunidade manual */}
          {showManualForm ? (
            <Card>
              <CardHeader>
                <CardTitle>Registrar oportunidade verificada manualmente</CardTitle>
                <CardDescription>
                  Ideal quando a API oficial ainda não estiver ativa (ex.: Amazon antes das vendas
                  qualificadas ou achados do Portal do Afiliado). Passa por deduplicação, histórico,
                  pontuação 0–100 e alertas reais.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateManualOffer} className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <Label className="mb-1">Marketplace *</Label>
                      <Select value={manMktId} onChange={(e) => setManMktId(e.target.value)}>
                        {props.marketplaces.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Label className="mb-1">Nome do produto *</Label>
                      <Input
                        value={manTitle}
                        onChange={(e) => setManTitle(e.target.value)}
                        placeholder="Nome real do produto"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1">URL oficial do produto *</Label>
                      <Input
                        type="url"
                        value={manUrl}
                        onChange={(e) => setManUrl(e.target.value)}
                        placeholder="https://..."
                        required
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Link de afiliado (opcional, preservado)</Label>
                      <Input
                        type="url"
                        value={manAffiliateUrl}
                        onChange={(e) => setManAffiliateUrl(e.target.value)}
                        placeholder="https://..."
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                    <div>
                      <Label className="mb-1">Categoria</Label>
                      <Input
                        value={manCategory}
                        onChange={(e) => setManCategory(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Preço atual (R$)</Label>
                      <Input
                        value={manPrice}
                        onChange={(e) => setManPrice(e.target.value)}
                        placeholder="149,90"
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Preço anterior (fonte)</Label>
                      <Input
                        value={manPrevPrice}
                        onChange={(e) => setManPrevPrice(e.target.value)}
                        placeholder="219,90"
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Cupom (se ativo)</Label>
                      <Input
                        value={manCoupon}
                        onChange={(e) => setManCoupon(e.target.value)}
                        placeholder="EXEMPLO10"
                      />
                    </div>
                  </div>
                  <div>
                    <Label className="mb-1">Descrição factual</Label>
                    <Textarea
                      rows={2}
                      value={manDescription}
                      onChange={(e) => setManDescription(e.target.value)}
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowManualForm(false)}
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={isPending}>
                      <Save className="h-4 w-4" />
                      Salvar e pontuar oportunidade
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {/* Filtros do Radar */}
          <Card>
            <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-7">
              <Select value={mktFilter} onChange={(e) => setMktFilter(e.target.value)}>
                <option value="all">Marketplace</option>
                {props.marketplaces.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
              <Input
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                placeholder="Categoria..."
              />
              <Input
                type="number"
                value={maxPriceFilter}
                onChange={(e) => setMaxPriceFilter(e.target.value)}
                placeholder="Preço máx (R$)"
              />
              <Input
                type="number"
                value={minDiscountFilter}
                onChange={(e) => setMinDiscountFilter(e.target.value)}
                placeholder="Desc. mín (%)"
              />
              <Input
                type="number"
                value={minScoreFilter}
                onChange={(e) => setMinScoreFilter(e.target.value)}
                placeholder="Nota mín (0-100)"
              />
              <Input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
              />
              <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="all">Todos status</option>
                <option value="new">Novas</option>
                <option value="reviewing">Em análise</option>
                <option value="approved_for_content">Aprovadas p/ conteúdo</option>
                <option value="converted">Convertidas</option>
                <option value="discarded">Descartadas</option>
                <option value="expired">Vencidas</option>
              </Select>
            </CardContent>
          </Card>

          {/* Lista de Oportunidades */}
          {filteredOffers.length === 0 ? (
            <EmptyState
              icon={<Radar className="h-6 w-6" />}
              title="Nenhuma oportunidade registrada com estes filtros"
              description="Cadastre palavras-chave monitoradas com API oficial configurada ou clique em 'Registrar oferta manual' para iniciar o comparador de preços, pontuação explicável e análise com IA."
            />
          ) : (
            <div className="space-y-4">
              {filteredOffers.map((offer) => {
                const mkt = mktMap.get(offer.marketplace_id);
                const scoreRec = scoreMap.get(offer.id);
                const offerCoupons = props.coupons.filter(
                  (c) => c.offer_discovery_id === offer.id && c.is_active
                );
                const offerHistory = props.priceHistory.filter(
                  (h) => h.offer_discovery_id === offer.id
                );
                const comparison = analyzePriceHistory({
                  currentPrice: offer.current_price,
                  sourcePreviousPrice: offer.source_previous_price,
                  historyPoints: offerHistory.map((h) => ({
                    price: Number(h.current_price),
                    recordedAt: h.recorded_at,
                  })),
                  dataFetchedAt: offer.data_fetched_at,
                  expiresAt: offer.expires_at,
                });
                const isExpanded = expandedOfferId === offer.id;

                return (
                  <Card key={offer.id}>
                    <CardContent className="space-y-4 p-5">
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-slate-900">{offer.title}</h3>
                            <Badge tone="brand">{mkt?.name ?? "Marketplace"}</Badge>
                            {offer.category ? <Badge tone="neutral">{offer.category}</Badge> : null}
                            {offer.discount_percent ? (
                              <Badge tone="success">-{offer.discount_percent}%</Badge>
                            ) : null}
                            {offerCoupons.map((cp) => (
                              <Badge key={cp.id} tone="info">
                                Cupom: {cp.code}
                              </Badge>
                            ))}
                            {comparison.isStale ? (
                              <Badge tone="warning">Dados &gt; 24h (revalidar)</Badge>
                            ) : null}
                            {comparison.isExpired || offer.status === "expired" ? (
                              <Badge tone="danger">Oferta vencida</Badge>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-baseline gap-3 pt-1">
                            <span className="text-lg font-bold text-slate-900">
                              {formatCurrency(offer.current_price, offer.currency)}
                            </span>
                            {offer.source_previous_price ? (
                              <span className="text-xs text-slate-500">
                                Anterior (fonte):{" "}
                                <span className="line-through">
                                  {formatCurrency(offer.source_previous_price, offer.currency)}
                                </span>
                              </span>
                            ) : null}
                            {offer.commission_rate !== null ? (
                              <span className="text-xs text-emerald-700">
                                Comissão oficial: {offer.commission_rate}%
                              </span>
                            ) : null}
                          </div>

                          <p className="text-xs text-slate-500">
                            {comparison.historicalStatusNote} · Consulta:{" "}
                            {formatSaoPauloDateTime(offer.data_fetched_at)}
                          </p>
                        </div>

                        {/* Pontuação explicável 0–100 */}
                        <div className="flex shrink-0 items-center gap-3">
                          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-center">
                            <p className="text-[10px] font-medium uppercase text-slate-500">
                              Nota Radar
                            </p>
                            <p className="text-xl font-extrabold text-slate-900">
                              {scoreRec?.total_score ?? 0}
                              <span className="text-xs font-normal text-slate-400">/100</span>
                            </p>
                            <p className="text-[10px] font-medium text-slate-600">
                              {scoreRec
                                ? CLASSIFICATION_LABELS[scoreRec.classification]
                                : "Não pontuada"}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Ações principais */}
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                        <Button
                          type="button"
                          size="sm"
                          disabled={isPending || offer.status === "expired"}
                          onClick={() => handleConvertOffer(offer.id)}
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                          Transformar em achadinho
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={analyzingOfferId === offer.id}
                          onClick={() => handleAnalyzeOffer(offer.id)}
                        >
                          {analyzingOfferId === offer.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          Analisar com IA
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setExpandedOfferId(isExpanded ? null : offer.id)}
                        >
                          {isExpanded ? "Ocultar detalhes" : "Ver pontuação e histórico"}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() =>
                            startTransition(async () => {
                              const res = await updateOfferStatusAction(
                                offer.id,
                                offer.status,
                                !offer.is_featured
                              );
                              setFeedback({ ok: res.ok, message: res.message });
                            })
                          }
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              offer.is_featured ? "fill-amber-400 text-amber-500" : ""
                            }`}
                          />
                          {offer.is_featured ? "Destaque" : "Destacar"}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() =>
                            startTransition(async () => {
                              const res = await addProductMonitoringAction({
                                marketplace_id: offer.marketplace_id,
                                offer_discovery_id: offer.id,
                                product_name: offer.title,
                                product_url: offer.original_url,
                                target_price: offer.current_price
                                  ? Number((offer.current_price * 0.9).toFixed(2))
                                  : null,
                                min_discount_percent: 10,
                                last_observed_price: offer.current_price,
                              });
                              setFeedback({ ok: res.ok, message: res.message });
                            })
                          }
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Monitorar preço
                        </Button>

                        {offer.status !== "discarded" ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isPending}
                            onClick={() =>
                              startTransition(async () => {
                                const res = await updateOfferStatusAction(offer.id, "discarded");
                                setFeedback({ ok: res.ok, message: res.message });
                              })
                            }
                          >
                            <X className="h-3.5 w-3.5 text-red-600" />
                            Descartar
                          </Button>
                        ) : null}

                        {offer.converted_product_id ? (
                          <Link
                            href={`/estudio?product=${offer.converted_product_id}`}
                            className="ml-auto text-xs font-medium text-emerald-700 underline"
                          >
                            Abrir achadinho no Estúdio →
                          </Link>
                        ) : null}
                      </div>

                      {/* Painel expansível: Explicação da nota + Gráfico de preços + Análise IA */}
                      {isExpanded ? (
                        <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 lg:grid-cols-2">
                          <div className="space-y-3">
                            <PriceHistoryChart
                              points={offerHistory}
                              sourcePreviousPrice={offer.source_previous_price}
                              currency={offer.currency}
                            />

                            {offer.ai_analysis ? (
                              <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50/50 p-3 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-sky-900">
                                    Análise IA ({offer.ai_analysis.model})
                                  </span>
                                  <Badge
                                    tone={
                                      offer.ai_analysis.recommend_publish ? "success" : "warning"
                                    }
                                  >
                                    {offer.ai_analysis.recommend_publish
                                      ? "Recomendada para divulgação"
                                      : "Revisar antes de divulgar"}
                                  </Badge>
                                </div>
                                <p className="text-slate-700">{offer.ai_analysis.why_attention}</p>
                                <p className="font-medium text-slate-900">
                                  Título sugerido: {offer.ai_analysis.suggested_title}
                                </p>
                                {offer.ai_analysis.inconsistencies.length > 0 ? (
                                  <div className="text-amber-800">
                                    <strong>Inconsistências:</strong>{" "}
                                    {offer.ai_analysis.inconsistencies.join(" · ")}
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </div>

                          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                            <p className="text-xs font-semibold text-slate-800">
                              Explicação da pontuação ({scoreRec?.total_score ?? 0}/100)
                            </p>
                            {(scoreRec?.factors ?? []).map((f) => (
                              <div
                                key={f.key}
                                className="flex items-start justify-between gap-2 border-b border-slate-200/60 py-1.5 text-[11px] last:border-0"
                              >
                                <div>
                                  <p className="font-medium text-slate-800">{f.label}</p>
                                  <p className="text-slate-500">{f.explanation}</p>
                                </div>
                                <span className="shrink-0 font-mono font-semibold text-slate-900">
                                  {f.points}/{f.maxPoints}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* ================= ABA 2: PALAVRAS-CHAVE MONITORADAS ================= */}
      {tab === "keywords" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Nova pesquisa monitorada</CardTitle>
              <CardDescription>
                Configure palavras-chave, categoria, faixa de preço e intervalo de consulta
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddKeyword} className="space-y-3">
                <div>
                  <Label className="mb-1">Palavra-chave *</Label>
                  <Input
                    value={kwText}
                    onChange={(e) => setKwText(e.target.value)}
                    placeholder="Ex.: fone bluetooth, air fryer..."
                    required
                  />
                </div>
                <div>
                  <Label className="mb-1">Categoria</Label>
                  <Select value={kwCategory} onChange={(e) => setKwCategory(e.target.value)}>
                    {CATEGORY_SUGGESTIONS.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label className="mb-1">Marketplace</Label>
                  <Select value={kwMktId} onChange={(e) => setKwMktId(e.target.value)}>
                    <option value="all">Todos (ML, Shopee, Amazon)</option>
                    {props.marketplaces.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="mb-1">Preço máx. (R$)</Label>
                    <Input
                      value={kwMaxPrice}
                      onChange={(e) => setKwMaxPrice(e.target.value)}
                      placeholder="500"
                    />
                  </div>
                  <div>
                    <Label className="mb-1">Desconto mín. (%)</Label>
                    <Input
                      type="number"
                      value={kwMinDiscount}
                      onChange={(e) => setKwMinDiscount(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <Label className="mb-1">Intervalo entre execuções</Label>
                  <Select value={kwInterval} onChange={(e) => setKwInterval(e.target.value)}>
                    <option value="120">A cada 2 horas</option>
                    <option value="240">A cada 4 horas (econômico)</option>
                    <option value="480">A cada 8 horas</option>
                    <option value="1440">1 vez por dia</option>
                  </Select>
                </div>
                <Button type="submit" className="w-full" disabled={isPending}>
                  <Plus className="h-4 w-4" />
                  Adicionar pesquisa monitorada
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-3 lg:col-span-2">
            {props.keywords.length === 0 ? (
              <EmptyState
                icon={<Tag className="h-6 w-6" />}
                title="Nenhuma palavra-chave monitorada"
                description="Cadastre listas de termos por categoria ao lado para o Radar consultar automaticamente respeitando os limites das fontes oficiais."
              />
            ) : (
              props.keywords.map((kw) => (
                <Card key={kw.id}>
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{kw.keyword}</span>
                        {kw.category ? <Badge tone="neutral">{kw.category}</Badge> : null}
                        <Badge tone={kw.is_active ? "success" : "neutral"}>
                          {kw.is_active ? "Ativa" : "Pausada"}
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {kw.marketplace_id
                          ? mktMap.get(kw.marketplace_id)?.name ?? "Marketplace"
                          : "Todos marketplaces"}{" "}
                        · Intervalo: {kw.interval_minutes} min · Última execução:{" "}
                        {formatSaoPauloDateTime(kw.last_run_at)}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={scanning}
                        onClick={() => handleRunScan(kw.id)}
                      >
                        <Play className="h-3.5 w-3.5" />
                        Consultar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() =>
                          startTransition(async () => {
                            const res = await toggleMonitoredKeywordAction(kw.id, !kw.is_active);
                            setFeedback({ ok: res.ok, message: res.message });
                          })
                        }
                      >
                        {kw.is_active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() =>
                          startTransition(async () => {
                            const res = await deleteMonitoredKeywordAction(kw.id);
                            setFeedback({ ok: res.ok, message: res.message });
                          })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-600" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </div>
      ) : null}

      {/* ================= ABA 3: MONITORAMENTO INDIVIDUAL ================= */}
      {tab === "monitoring" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle>Monitorar produto individual</CardTitle>
              <CardDescription>
                Defina preço desejado e desconto mínimo para disparar alertas automáticos
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddMonitoring} className="space-y-3">
                <div>
                  <Label className="mb-1">Marketplace</Label>
                  <Select value={monMktId} onChange={(e) => setMonMktId(e.target.value)}>
                    {props.marketplaces.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label className="mb-1">Nome do produto *</Label>
                  <Input
                    value={monName}
                    onChange={(e) => setMonName(e.target.value)}
                    placeholder="Ex.: Kindle 11ª Geração"
                    required
                  />
                </div>
                <div>
                  <Label className="mb-1">URL do produto *</Label>
                  <Input
                    type="url"
                    value={monUrl}
                    onChange={(e) => setMonUrl(e.target.value)}
                    placeholder="https://..."
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="mb-1">Preço desejado (R$)</Label>
                    <Input
                      value={monTargetPrice}
                      onChange={(e) => setMonTargetPrice(e.target.value)}
                      placeholder="399,00"
                    />
                  </div>
                  <div>
                    <Label className="mb-1">Desconto mín. (%)</Label>
                    <Input
                      type="number"
                      value={monMinDiscount}
                      onChange={(e) => setMonMinDiscount(e.target.value)}
                      placeholder="15"
                    />
                  </div>
                </div>
                <Button type="submit" className="w-full" disabled={isPending}>
                  <Plus className="h-4 w-4" />
                  Adicionar ao monitoramento
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-3 lg:col-span-2">
            {props.monitoring.length === 0 ? (
              <EmptyState
                icon={<Eye className="h-6 w-6" />}
                title="Nenhum produto em monitoramento individual"
                description="Adicione produtos ao lado ou clique em 'Monitorar preço' em qualquer oferta do Radar."
              />
            ) : (
              props.monitoring.map((item) => (
                <Card key={item.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-sm font-semibold text-slate-900">
                            {item.product_name}
                          </h3>
                          <Badge
                            tone={
                              item.status === "triggered"
                                ? "success"
                                : item.status === "active"
                                  ? "info"
                                  : "neutral"
                            }
                          >
                            {item.status === "triggered"
                              ? "Meta atingida!"
                              : item.status === "active"
                                ? "Ativo"
                                : "Pausado"}
                          </Badge>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          Meta: {formatCurrency(item.target_price)} · Último observado:{" "}
                          {formatCurrency(item.last_observed_price)} · Verificado em{" "}
                          {formatSaoPauloDateTime(item.last_checked_at)}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() =>
                            startTransition(async () => {
                              const res = await toggleProductMonitoringAction(
                                item.id,
                                item.status === "paused" ? "active" : "paused"
                              );
                              setFeedback({ ok: res.ok, message: res.message });
                            })
                          }
                        >
                          {item.status === "paused" ? "Retomar" : "Pausar"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() =>
                            startTransition(async () => {
                              const res = await deleteProductMonitoringAction(item.id);
                              setFeedback({ ok: res.ok, message: res.message });
                            })
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-600" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
                      <Input
                        value={monPriceChecks[item.id] ?? ""}
                        onChange={(e) =>
                          setMonPriceChecks((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        placeholder="Registrar preço observado (R$)"
                        className="h-8 w-56 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => {
                          const parsed = Number(
                            (monPriceChecks[item.id] ?? "").replace(",", ".")
                          );
                          startTransition(async () => {
                            const res = await recordMonitoredPriceCheckAction(item.id, parsed);
                            setFeedback({ ok: res.ok, message: res.message });
                            if (res.ok) {
                              setMonPriceChecks((prev) => ({ ...prev, [item.id]: "" }));
                            }
                          });
                        }}
                      >
                        Registrar coleta
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </div>
      ) : null}

      {/* ================= ABA 4: CENTRAL DE ALERTAS ================= */}
      {tab === "alerts" ? (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Central de alertas inteligentes</CardTitle>
              <CardDescription>
                Quedas de preço, cupons encontrados, notas altas, metas atingidas e validade.
                Preparado para notificações externas futuras (e-mail/push/webhook, sem WhatsApp não
                oficial).
              </CardDescription>
            </div>
            {unreadAlertsCount > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isPending}
                onClick={() =>
                  startTransition(async () => {
                    const res = await markAllRadarAlertsReadAction();
                    setFeedback({ ok: res.ok, message: res.message });
                  })
                }
              >
                <Check className="h-3.5 w-3.5" />
                Marcar todos como lidos
              </Button>
            ) : null}
          </CardHeader>
          <CardContent>
            {props.alerts.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-6 w-6" />}
                title="Nenhum alerta no momento"
                description="Quando ofertas atingirem sua pontuação mínima, desconto mínimo, cupom ou meta de preço, os alertas aparecerão aqui."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {props.alerts.map((alert) => (
                  <li
                    key={alert.id}
                    className={`flex items-start justify-between gap-3 py-3 ${
                      alert.is_read ? "opacity-60" : ""
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-slate-900">{alert.title}</span>
                        <Badge
                          tone={
                            alert.severity === "urgent"
                              ? "danger"
                              : alert.severity === "high"
                                ? "warning"
                                : "info"
                          }
                        >
                          {alert.alert_type}
                        </Badge>
                      </div>
                      <p className="text-xs text-slate-600">{alert.message}</p>
                      <p className="text-[11px] text-slate-400">
                        {formatSaoPauloDateTime(alert.created_at)}
                      </p>
                    </div>
                    {!alert.is_read ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() =>
                          startTransition(async () => {
                            await markRadarAlertReadAction(alert.id);
                          })
                        }
                      >
                        Lido
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* ================= ABA 5: CONFIGURAÇÕES, PESOS, ORÇAMENTO IA & FONTES ================= */}
      {tab === "config" ? (
        <div className="space-y-6">
          <form onSubmit={handleSaveRadarSettings} className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>Pesos da pontuação (0 a 100)</CardTitle>
                  <CardDescription>
                    Ajuste a importância de cada critério; o motor normaliza automaticamente para
                    100 pontos.
                  </CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(
                    [
                      ["discount_verified", "Desconto comprovado"],
                      ["price_evolution", "Evolução do preço"],
                      ["source_reliability", "Confiabilidade da fonte"],
                      ["availability", "Disponibilidade"],
                      ["coupon_available", "Cupom ativo"],
                      ["affiliate_commission", "Comissão oficial"],
                      ["category_relevance", "Relevância da categoria"],
                      ["editorial_potential", "Prontidão editorial"],
                      ["freshness", "Atualidade"],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <Label className="mb-1">{label}</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={cfg.scoring_weights[key]}
                        onChange={(e) =>
                          setCfg((prev) => ({
                            ...prev,
                            scoring_weights: {
                              ...prev.scoring_weights,
                              [key]: Number(e.target.value) || 0,
                            },
                          }))
                        }
                      />
                    </div>
                  ))}
                </CardContent>
              </Card>

              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Critérios de alerta e classificação</CardTitle>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1">Nota mínima p/ alerta</Label>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={cfg.alerts.min_score}
                        onChange={(e) =>
                          setCfg((prev) => ({
                            ...prev,
                            alerts: { ...prev.alerts, min_score: Number(e.target.value) || 0 },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Desconto mínimo p/ alerta (%)</Label>
                      <Input
                        type="number"
                        min={0}
                        max={95}
                        value={cfg.alerts.min_discount_percent}
                        onChange={(e) =>
                          setCfg((prev) => ({
                            ...prev,
                            alerts: {
                              ...prev.alerts,
                              min_discount_percent: Number(e.target.value) || 0,
                            },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Corte: Excelente (&ge;)</Label>
                      <Input
                        type="number"
                        value={cfg.classification_thresholds.excellent}
                        onChange={(e) =>
                          setCfg((prev) => ({
                            ...prev,
                            classification_thresholds: {
                              ...prev.classification_thresholds,
                              excellent: Number(e.target.value) || 80,
                            },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Corte: Boa (&ge;)</Label>
                      <Input
                        type="number"
                        value={cfg.classification_thresholds.good}
                        onChange={(e) =>
                          setCfg((prev) => ({
                            ...prev,
                            classification_thresholds: {
                              ...prev.classification_thresholds,
                              good: Number(e.target.value) || 60,
                            },
                          }))
                        }
                      />
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <div className="flex items-center gap-2">
                      <Cpu className="h-4 w-4 text-slate-600" />
                      <CardTitle>Orçamento e limites de IA (Gemini)</CardTitle>
                    </div>
                    <CardDescription>
                      Consumo atual no mês: US$ {props.aiMonthSpentUsd.toFixed(6)} · Chamadas hoje:{" "}
                      {props.aiTodayCalls}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label className="mb-1">Orçamento mensal máx. (USD)</Label>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        value={cfg.ai_budget.monthly_limit_usd}
                        onChange={(e) =>
                          setCfg((prev) => ({
                            ...prev,
                            ai_budget: {
                              ...prev.ai_budget,
                              monthly_limit_usd: Number(e.target.value) || 0,
                            },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Limite diário de chamadas IA</Label>
                      <Input
                        type="number"
                        min={0}
                        value={cfg.ai_budget.daily_max_calls}
                        onChange={(e) =>
                          setCfg((prev) => ({
                            ...prev,
                            ai_budget: {
                              ...prev.ai_budget,
                              daily_max_calls: Number(e.target.value) || 0,
                            },
                          }))
                        }
                      />
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={isPending}>
                <Save className="h-4 w-4" />
                Salvar configurações do Radar
              </Button>
            </div>
          </form>

          {/* Status e Limitações das Fontes Oficiais */}
          <Card>
            <CardHeader>
              <CardTitle>Fontes autorizadas dos marketplaces</CardTitle>
              <CardDescription>
                Limites por hora, cache TTL e transparência sobre requisitos oficiais
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {props.sources.map((src) => (
                <div
                  key={src.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{src.display_name}</span>
                    <div className="flex items-center gap-2">
                      <Badge tone="neutral">
                        Limite: {src.max_requests_per_hour} req/h · Cache: {src.cache_ttl_minutes} min
                      </Badge>
                      <Badge tone={src.last_status === "ready" ? "success" : "warning"}>
                        {src.last_status}
                      </Badge>
                    </div>
                  </div>
                  {src.limitations_note ? (
                    <p className="mt-1.5 leading-relaxed text-slate-600">{src.limitations_note}</p>
                  ) : null}
                  {src.last_error ? (
                    <p className="mt-1 text-amber-700">Última observação: {src.last_error}</p>
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>

          {/* Logs de execução do Radar */}
          <Card>
            <CardHeader>
              <CardTitle>Logs de execução e consumo do Radar</CardTitle>
            </CardHeader>
            <CardContent>
              {props.executionLogs.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma execução registrada ainda.</p>
              ) : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {props.executionLogs.map((log) => (
                    <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <div>
                        <span className="font-medium text-slate-800">{log.execution_type}</span> ·{" "}
                        {log.items_scanned} lidos, {log.items_saved} salvos, {log.api_calls_count}{" "}
                        req API, {log.cache_hits} cache
                        {log.error_message ? ` — ${log.error_message}` : ""}
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {formatSaoPauloDateTime(log.started_at)} ({log.status})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
