import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { RadarDashboard } from "@/components/radar-dashboard";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { Marketplace } from "@/types/database";
import {
  DEFAULT_RADAR_SETTINGS,
  type CouponItem,
  type MarketplaceSource,
  type MonitoredKeyword,
  type OfferDiscovery,
  type OfferScoreRecord,
  type PriceHistoryPoint,
  type ProductMonitoringItem,
  type RadarAlertItem,
  type RadarExecutionLog,
  type RadarSettings,
} from "@/types/radar";

export const metadata: Metadata = {
  title: "Radar de ofertas",
};

export default async function RadarPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  // Garante inicialização idempotente das 3 fontes oficiais (sem dados fictícios)
  await supabase.rpc("ensure_radar_sources").then(() => undefined, () => undefined);

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

  const [
    profileRes,
    marketplacesRes,
    sourcesRes,
    keywordsRes,
    offersRes,
    scoresRes,
    couponsRes,
    historyRes,
    monitoringRes,
    alertsRes,
    logsRes,
    aiLogsRes,
  ] = await Promise.all([
    supabase.from("profiles").select("radar_settings").eq("id", userId).maybeSingle(),
    supabase
      .from("marketplaces")
      .select("*")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
    supabase
      .from("marketplace_sources")
      .select("*")
      .eq("user_id", userId)
      .order("display_name", { ascending: true }),
    supabase
      .from("monitored_keywords")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("offer_discoveries")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("offer_scores").select("*").eq("user_id", userId),
    supabase.from("coupons").select("*").eq("user_id", userId).eq("is_active", true),
    supabase
      .from("price_history")
      .select("*")
      .eq("user_id", userId)
      .order("recorded_at", { ascending: true })
      .limit(400),
    supabase
      .from("product_monitoring")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("radar_alerts")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("radar_execution_logs")
      .select("*")
      .eq("user_id", userId)
      .order("started_at", { ascending: false })
      .limit(20),
    supabase
      .from("ai_usage_logs")
      .select("estimated_cost_usd, created_at")
      .eq("user_id", userId)
      .eq("status", "success")
      .gte("created_at", monthStart),
  ]);

  const rawSettings = (profileRes.data?.radar_settings as Partial<RadarSettings> | null) ?? null;
  const settings: RadarSettings = {
    scoring_weights: {
      ...DEFAULT_RADAR_SETTINGS.scoring_weights,
      ...(rawSettings?.scoring_weights ?? {}),
    },
    classification_thresholds: {
      ...DEFAULT_RADAR_SETTINGS.classification_thresholds,
      ...(rawSettings?.classification_thresholds ?? {}),
    },
    alerts: {
      ...DEFAULT_RADAR_SETTINGS.alerts,
      ...(rawSettings?.alerts ?? {}),
    },
    ai_budget: {
      ...DEFAULT_RADAR_SETTINGS.ai_budget,
      ...(rawSettings?.ai_budget ?? {}),
    },
  };

  const aiRows = (aiLogsRes.data ?? []) as Array<{
    estimated_cost_usd: number | null;
    created_at: string;
  }>;
  const aiMonthSpentUsd = aiRows.reduce(
    (sum, r) => sum + Number(r.estimated_cost_usd ?? 0),
    0
  );
  const aiTodayCalls = aiRows.filter((r) => r.created_at >= dayStart).length;

  return (
    <div>
      <PageHeader
        title="Radar inteligente de ofertas"
        description="Descubra, compare histórico de preços, pontue de 0 a 100, analise com IA e converta ofertas verificadas em achadinhos."
      />

      <RadarDashboard
        marketplaces={(marketplacesRes.data ?? []) as Marketplace[]}
        sources={(sourcesRes.data ?? []) as MarketplaceSource[]}
        keywords={(keywordsRes.data ?? []) as MonitoredKeyword[]}
        offers={(offersRes.data ?? []) as OfferDiscovery[]}
        scores={(scoresRes.data ?? []) as OfferScoreRecord[]}
        coupons={(couponsRes.data ?? []) as CouponItem[]}
        priceHistory={(historyRes.data ?? []) as PriceHistoryPoint[]}
        monitoring={(monitoringRes.data ?? []) as ProductMonitoringItem[]}
        alerts={(alertsRes.data ?? []) as RadarAlertItem[]}
        executionLogs={(logsRes.data ?? []) as RadarExecutionLog[]}
        settings={settings}
        aiMonthSpentUsd={aiMonthSpentUsd}
        aiTodayCalls={aiTodayCalls}
      />
    </div>
  );
}
