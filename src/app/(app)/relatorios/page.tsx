import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import {
  IntelligenceCenter,
  type AnalyticsProductRow,
} from "@/components/intelligence-center";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { AiUsageLog, Marketplace } from "@/types/database";
import type {
  AffiliateCommissionRow,
  AffiliateSaleRow,
  AiInsightRow,
  AiRecommendationRow,
  AnalyticsEventRow,
  ChannelInsightRow,
  ReportImportRow,
} from "@/types/analytics";

export const metadata: Metadata = {
  title: "Centro de Inteligência e Relatórios",
};

interface ProductQuery {
  id: string;
  title: string;
  category: string | null;
  marketplace_id: string;
  promo_price: number | null;
  original_price: number | null;
  status: string;
  last_synced_at: string;
  affiliate_links: Array<{ clicks_count: number }> | null;
  publication_jobs: Array<{ published_at: string | null; status: string }> | null;
}

export default async function ReportsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [
    marketplacesRes,
    productsRes,
    pubsRes,
    salesRes,
    commsRes,
    eventsRes,
    channelRes,
    importsRes,
    insightsRes,
    recsRes,
    aiLogsRes,
  ] = await Promise.all([
    supabase
      .from("marketplaces")
      .select("*")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select(
        "id, title, category, marketplace_id, promo_price, original_price, status, last_synced_at, affiliate_links(clicks_count), publication_jobs(published_at, status)"
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("publication_jobs")
      .select("published_at")
      .eq("user_id", userId)
      .eq("status", "published")
      .not("published_at", "is", null),
    supabase
      .from("affiliate_sales")
      .select("*")
      .eq("user_id", userId)
      .order("sale_date", { ascending: false })
      .limit(500),
    supabase
      .from("affiliate_commissions")
      .select("*")
      .eq("user_id", userId)
      .order("sale_date", { ascending: false })
      .limit(500),
    supabase
      .from("analytics_events")
      .select("*")
      .eq("user_id", userId)
      .order("occurred_at", { ascending: false })
      .limit(500),
    supabase
      .from("channel_insights")
      .select("*")
      .eq("user_id", userId)
      .order("metric_date", { ascending: false })
      .limit(200),
    supabase
      .from("report_imports")
      .select("*")
      .eq("user_id", userId)
      .order("imported_at", { ascending: false })
      .limit(30),
    supabase
      .from("ai_insights")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("ai_recommendations")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("ai_usage_logs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const rawProducts = (productsRes.data ?? []) as unknown as ProductQuery[];
  const products: AnalyticsProductRow[] = rawProducts.map((p) => {
    const clicks = (p.affiliate_links ?? []).reduce(
      (s, l) => s + Number(l.clicks_count ?? 0),
      0
    );
    const publishedDates = (p.publication_jobs ?? [])
      .filter((j) => j.status === "published" && j.published_at)
      .map((j) => j.published_at!)
      .sort()
      .reverse();

    return {
      id: p.id,
      title: p.title,
      category: p.category,
      marketplace_id: p.marketplace_id,
      promo_price: p.promo_price,
      original_price: p.original_price,
      status: p.status,
      last_synced_at: p.last_synced_at,
      clicks_count: clicks,
      last_published_at: publishedDates[0] ?? null,
    };
  });

  return (
    <div>
      <PageHeader
        title="Centro de Inteligência e Resultados"
        description="Dashboard executivo, comparação entre marketplaces, finanças de comissões, importação CSV/XLSX, exportação e Consultor IA."
      />

      <IntelligenceCenter
        marketplaces={(marketplacesRes.data ?? []) as Marketplace[]}
        products={products}
        publicationsCountByDate={
          (pubsRes.data ?? []) as Array<{ published_at: string }>
        }
        sales={(salesRes.data ?? []) as AffiliateSaleRow[]}
        commissions={(commsRes.data ?? []) as AffiliateCommissionRow[]}
        events={(eventsRes.data ?? []) as AnalyticsEventRow[]}
        channelInsights={(channelRes.data ?? []) as ChannelInsightRow[]}
        imports={(importsRes.data ?? []) as ReportImportRow[]}
        aiInsights={(insightsRes.data ?? []) as AiInsightRow[]}
        recommendations={(recsRes.data ?? []) as AiRecommendationRow[]}
        aiUsageLogs={(aiLogsRes.data ?? []) as AiUsageLog[]}
      />
    </div>
  );
}
