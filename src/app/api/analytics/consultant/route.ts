import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runAiConsultant } from "@/lib/analytics/consultant.server";
import { computeExecutiveKpis, resolvePeriodRange } from "@/lib/analytics/metrics";
import { checkUserAiBudget } from "@/lib/radar/ai-analyst.server";
import { DEFAULT_RADAR_SETTINGS, type RadarSettings } from "@/types/radar";
import type {
  AffiliateCommissionRow,
  AffiliateSaleRow,
  AnalyticsPeriodKey,
} from "@/types/analytics";

const consultantReqSchema = z.object({
  mode: z.enum(["daily", "weekly", "monthly", "qa"]),
  period: z.enum(["today", "last_7d", "last_30d", "this_month", "last_month", "custom"]).default("last_30d"),
  start: z.string().optional(),
  end: z.string().optional(),
  question: z.string().trim().max(400).optional(),
  forceRefresh: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "Supabase não configurado." }, { status: 503 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "Não autenticado." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido." }, { status: 400 });
  }

  const parsed = consultantReqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Parâmetros inválidos." }, { status: 400 });
  }

  const input = parsed.data;
  const effectivePeriod: AnalyticsPeriodKey =
    input.mode === "daily"
      ? "today"
      : input.mode === "weekly"
        ? "last_7d"
        : input.mode === "monthly"
          ? "this_month"
          : input.period;
  const range = resolvePeriodRange(effectivePeriod, input.start, input.end);

  const cacheKey = crypto
    .createHash("sha256")
    .update(`${input.mode}:${range.startDate}:${range.endDate}:${(input.question ?? "").toLowerCase()}`)
    .digest("hex")
    .slice(0, 32);

  // Cache de análises para economizar tokens de IA
  if (!input.forceRefresh) {
    const { data: cached } = await supabase
      .from("ai_insights")
      .select("*")
      .eq("user_id", user.id)
      .eq("cache_key", cacheKey)
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (cached) {
      return NextResponse.json({ ok: true, cached: true, insight: cached });
    }
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("radar_settings")
    .eq("id", user.id)
    .maybeSingle();

  const rawSettings = (profile?.radar_settings as Partial<RadarSettings> | null) ?? null;
  const aiBudget = {
    ...DEFAULT_RADAR_SETTINGS.ai_budget,
    ...(rawSettings?.ai_budget ?? {}),
  };

  const budgetCheck = await checkUserAiBudget(user.id, aiBudget);
  if (!budgetCheck.allowed) {
    return NextResponse.json(
      { ok: false, budgetExceeded: true, message: budgetCheck.reason },
      { status: 429 }
    );
  }

  // Coleta dados reais do período no Supabase
  const [mktsRes, prodsRes, linksRes, salesRes, commsRes, pubsRes, insightsRes, radarRes] =
    await Promise.all([
      supabase.from("marketplaces").select("id, name, slug").eq("user_id", user.id),
      supabase.from("products").select("id, title, category, marketplace_id, status").eq("user_id", user.id),
      supabase.from("affiliate_links").select("product_id, clicks_count").eq("user_id", user.id),
      supabase
        .from("affiliate_sales")
        .select("*")
        .eq("user_id", user.id)
        .gte("sale_date", range.startIso)
        .lte("sale_date", range.endIso),
      supabase
        .from("affiliate_commissions")
        .select("*")
        .eq("user_id", user.id)
        .gte("sale_date", range.startIso)
        .lte("sale_date", range.endIso),
      supabase
        .from("publication_jobs")
        .select("id")
        .eq("user_id", user.id)
        .eq("status", "published")
        .gte("published_at", range.startIso)
        .lte("published_at", range.endIso),
      supabase
        .from("channel_insights")
        .select("format_key, reach, impressions, likes, shares, clicks, attributed_sales, metric_origin")
        .eq("user_id", user.id)
        .gte("metric_date", range.startDate)
        .lte("metric_date", range.endDate),
      supabase
        .from("offer_discoveries")
        .select("title, category, current_price, discount_percent, status")
        .eq("user_id", user.id)
        .in("status", ["new", "reviewing", "approved_for_content"])
        .limit(8),
    ]);

  const sales = (salesRes.data ?? []) as AffiliateSaleRow[];
  const commissions = (commsRes.data ?? []) as AffiliateCommissionRow[];
  const totalClicks = (linksRes.data ?? []).reduce((s, l) => s + Number(l.clicks_count ?? 0), 0);

  const kpis = computeExecutiveKpis({
    productsPromoted: prodsRes.data?.length ?? 0,
    publicationsCompleted: pubsRes.data?.length ?? 0,
    totalClicks,
    sales,
    commissions,
  });

  const mktSummary = (mktsRes.data ?? []).map((m) => {
    const mSales = sales.filter((s) => s.marketplace_id === m.id && s.sale_status !== "cancelled");
    const mComms = commissions.filter((c) => c.marketplace_id === m.id && c.status !== "cancelled");
    return {
      marketplace: m.name,
      sales_count: mSales.length,
      sales_amount: mSales.reduce((acc, s) => acc + Number(s.order_amount), 0),
      commission_total: mComms.reduce((acc, c) => acc + Number(c.commission_amount), 0),
    };
  });

  const clickByProd = new Map<string, number>();
  for (const l of linksRes.data ?? []) {
    clickByProd.set(l.product_id, (clickByProd.get(l.product_id) ?? 0) + Number(l.clicks_count ?? 0));
  }

  const productStats = (prodsRes.data ?? []).map((p) => {
    const pSales = sales.filter((s) => s.product_id === p.id && s.sale_status !== "cancelled");
    const pComm = commissions
      .filter((c) => c.product_id === p.id && c.status !== "cancelled")
      .reduce((acc, c) => acc + Number(c.commission_amount), 0);
    return {
      title: p.title,
      category: p.category,
      clicks: clickByProd.get(p.id) ?? 0,
      sales_count: pSales.length,
      commission_total: pComm,
    };
  });

  const aiResult = await runAiConsultant({
    mode: input.mode,
    question: input.question,
    context: {
      periodLabel: range.label,
      periodStart: range.startDate,
      periodEnd: range.endDate,
      kpis: kpis as unknown as Record<string, unknown>,
      marketplaces: mktSummary,
      topProducts: [...productStats]
        .sort((a, b) => b.commission_total - a.commission_total || b.clicks - a.clicks)
        .slice(0, 8),
      highClickZeroSalesProducts: productStats
        .filter((p) => p.clicks > 0 && p.sales_count === 0)
        .sort((a, b) => b.clicks - a.clicks)
        .slice(0, 5),
      channels: (insightsRes.data ?? []).slice(0, 15),
      categories: [],
      radarOpportunities: radarRes.data ?? [],
    },
  });

  await supabase.from("ai_usage_logs").insert({
    user_id: user.id,
    provider: "gemini",
    model: aiResult.model,
    operation: `consultant_${input.mode}`,
    input_tokens: aiResult.inputTokens,
    output_tokens: aiResult.outputTokens,
    estimated_cost_usd: aiResult.estimatedCostUsd,
    status: aiResult.ok ? "success" : aiResult.notConfigured ? "not_configured" : "error",
    error_message: aiResult.error ?? null,
  });

  if (!aiResult.ok || !aiResult.data) {
    return NextResponse.json(
      {
        ok: false,
        notConfigured: Boolean(aiResult.notConfigured),
        message: aiResult.error ?? "Erro no Consultor Inteligente.",
      },
      { status: aiResult.notConfigured ? 503 : 502 }
    );
  }

  const { data: savedInsight } = await supabase
    .from("ai_insights")
    .insert({
      user_id: user.id,
      insight_type: input.mode,
      period_start: range.startDate,
      period_end: range.endDate,
      question: input.question ?? null,
      answer_summary: aiResult.data.answer_summary,
      supporting_data: {
        key_findings: aiResult.data.key_findings,
        recommended_actions: aiResult.data.recommended_actions,
        kpis,
      },
      limitations: aiResult.data.limitations,
      model: aiResult.model,
      input_tokens: aiResult.inputTokens,
      output_tokens: aiResult.outputTokens,
      estimated_cost_usd: aiResult.estimatedCostUsd,
      cache_key: cacheKey,
      expires_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
    })
    .select("*")
    .single();

  return NextResponse.json({
    ok: true,
    cached: false,
    insight: savedInsight,
  });
}
