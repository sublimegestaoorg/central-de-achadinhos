import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { analyzeOfferWithGemini, checkUserAiBudget } from "@/lib/radar/ai-analyst.server";
import { analyzePriceHistory } from "@/lib/radar/price-comparator";
import { DEFAULT_RADAR_SETTINGS, type RadarSettings } from "@/types/radar";

const analyzeSchema = z.object({
  offer_discovery_id: z.string().uuid("Oferta inválida."),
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

  const parsed = analyzeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Oferta inválida." }, { status: 400 });
  }

  const [{ data: profile }, { data: offer }] = await Promise.all([
    supabase.from("profiles").select("radar_settings").eq("id", user.id).maybeSingle(),
    supabase
      .from("offer_discoveries")
      .select("*, marketplaces(name), offer_scores(total_score), coupons(code, is_active)")
      .eq("id", parsed.data.offer_discovery_id)
      .eq("user_id", user.id)
      .single(),
  ]);

  if (!offer) {
    return NextResponse.json({ ok: false, message: "Oferta não encontrada." }, { status: 404 });
  }

  const settings = {
    ...DEFAULT_RADAR_SETTINGS,
    ...((profile?.radar_settings as Partial<RadarSettings> | null) ?? {}),
    ai_budget: {
      ...DEFAULT_RADAR_SETTINGS.ai_budget,
      ...(((profile?.radar_settings as Partial<RadarSettings> | null)?.ai_budget) ?? {}),
    },
  };

  // Controle de orçamento e limite diário de IA
  const budgetCheck = await checkUserAiBudget(user.id, settings.ai_budget);
  if (!budgetCheck.allowed) {
    return NextResponse.json(
      { ok: false, budgetExceeded: true, message: budgetCheck.reason },
      { status: 429 }
    );
  }

  const priceSummary = analyzePriceHistory({
    currentPrice: offer.current_price,
    sourcePreviousPrice: offer.source_previous_price,
    historyPoints: [],
    dataFetchedAt: offer.data_fetched_at,
    expiresAt: offer.expires_at,
  });

  const mkt = offer.marketplaces as unknown as { name: string } | null;
  const scores = offer.offer_scores as unknown as Array<{ total_score: number }> | { total_score: number } | null;
  const totalScore = Array.isArray(scores) ? scores[0]?.total_score ?? 0 : scores?.total_score ?? 0;
  const coupons = offer.coupons as unknown as Array<{ code: string; is_active: boolean }> | null;
  const activeCoupon = (coupons ?? []).find((c) => c.is_active)?.code ?? null;

  const result = await analyzeOfferWithGemini({
    title: offer.title,
    description: offer.description,
    category: offer.category,
    marketplaceName: mkt?.name ?? "Marketplace",
    currentPrice: offer.current_price,
    sourcePreviousPrice: offer.source_previous_price,
    observedMinPrice: offer.observed_lowest_price,
    observedPointsCount: offer.observed_points_count ?? 0,
    discountPercent: offer.discount_percent,
    couponCode: activeCoupon,
    commissionRate: offer.commission_rate,
    availability: offer.availability_status,
    totalScore,
    isStale: priceSummary.isStale,
    isExpired: priceSummary.isExpired,
  });

  await supabase.from("ai_usage_logs").insert({
    user_id: user.id,
    provider: "gemini",
    model: result.model,
    operation: "radar_offer_analysis",
    input_tokens: result.inputTokens,
    output_tokens: result.outputTokens,
    estimated_cost_usd: result.estimatedCostUsd,
    status: result.ok ? "success" : result.notConfigured ? "not_configured" : "error",
    error_message: result.error ?? null,
  });

  await supabase.from("radar_execution_logs").insert({
    user_id: user.id,
    marketplace_id: offer.marketplace_id,
    execution_type: "ai_analysis",
    status: result.ok ? "success" : result.notConfigured ? "not_configured" : "error",
    items_scanned: 1,
    ai_calls_count: 1,
    ai_estimated_cost_usd: result.estimatedCostUsd,
    error_message: result.error ?? null,
  });

  if (!result.ok || !result.analysis) {
    return NextResponse.json(
      {
        ok: false,
        notConfigured: Boolean(result.notConfigured),
        message: result.error ?? "Erro na análise com IA.",
      },
      { status: result.notConfigured ? 503 : 502 }
    );
  }

  await supabase
    .from("offer_discoveries")
    .update({ ai_analysis: result.analysis })
    .eq("id", offer.id)
    .eq("user_id", user.id);

  return NextResponse.json({
    ok: true,
    analysis: result.analysis,
    usage: {
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      estimatedCostUsd: result.estimatedCostUsd,
    },
  });
}
