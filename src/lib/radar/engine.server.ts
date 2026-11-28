import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { runMarketplaceConnector, type DiscoveredOfferRaw } from "@/lib/radar/connectors.server";
import { analyzePriceHistory, computeVerifiedDiscount } from "@/lib/radar/price-comparator";
import { calculateOfferScore, evaluateRadarAlertTriggers } from "@/lib/radar/scoring";
import { DEFAULT_RADAR_SETTINGS, type RadarSettings } from "@/types/radar";

function mergeRadarSettings(raw: unknown): RadarSettings {
  if (!raw || typeof raw !== "object") return DEFAULT_RADAR_SETTINGS;
  const obj = raw as Partial<RadarSettings>;
  return {
    scoring_weights: {
      ...DEFAULT_RADAR_SETTINGS.scoring_weights,
      ...(obj.scoring_weights ?? {}),
    },
    classification_thresholds: {
      ...DEFAULT_RADAR_SETTINGS.classification_thresholds,
      ...(obj.classification_thresholds ?? {}),
    },
    alerts: {
      ...DEFAULT_RADAR_SETTINGS.alerts,
      ...(obj.alerts ?? {}),
    },
    ai_budget: {
      ...DEFAULT_RADAR_SETTINGS.ai_budget,
      ...(obj.ai_budget ?? {}),
    },
  };
}

/**
 * Executa varredura do Radar (manual ou agendada via cron) respeitando:
 * - Limites por hora de cada marketplace (`marketplace_sources.max_requests_per_hour`)
 * - Cache TTL (`marketplace_sources.cache_ttl_minutes`) para evitar consultas redundantes
 * - Deduplicação por `canonical_key`
 * - Histórico real em `price_history`, pontuação explicável em `offer_scores` e alertas em `radar_alerts`
 * - Expiração automática de ofertas vencidas
 */
export async function runRadarScan(params: {
  userId?: string;
  executionType: "scheduled_scan" | "manual_scan";
  keywordId?: string;
}): Promise<{
  ok: boolean;
  scannedKeywords: number;
  itemsScanned: number;
  itemsSaved: number;
  alertsCreated: number;
  cacheHits: number;
  apiCalls: number;
  notes: string[];
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return {
      ok: false,
      scannedKeywords: 0,
      itemsScanned: 0,
      itemsSaved: 0,
      alertsCreated: 0,
      cacheHits: 0,
      apiCalls: 0,
      notes: ["SUPABASE_SERVICE_ROLE_KEY não configurada no backend."],
    };
  }

  const nowIso = new Date().toISOString();
  const notes: string[] = [];

  // 1. Marca ofertas vencidas como 'expired' (nunca divulgar oferta vencida como ativa)
  let expireQuery = admin
    .from("offer_discoveries")
    .update({ status: "expired" })
    .lt("expires_at", nowIso)
    .in("status", ["new", "reviewing", "approved_for_content"]);
  if (params.userId) expireQuery = expireQuery.eq("user_id", params.userId);
  await expireQuery;

  // 2. Busca palavras-chave ativas prontas para execução
  let kwQuery = admin
    .from("monitored_keywords")
    .select("*")
    .eq("is_active", true)
    .order("priority", { ascending: false })
    .limit(15);

  if (params.userId) kwQuery = kwQuery.eq("user_id", params.userId);
  if (params.keywordId) kwQuery = kwQuery.eq("id", params.keywordId);

  const { data: keywords } = await kwQuery;
  if (!keywords || keywords.length === 0) {
    return {
      ok: true,
      scannedKeywords: 0,
      itemsScanned: 0,
      itemsSaved: 0,
      alertsCreated: 0,
      cacheHits: 0,
      apiCalls: 0,
      notes: ["Nenhuma palavra-chave monitorada ativa para consultar."],
    };
  }

  let scannedKeywords = 0;
  let totalItemsScanned = 0;
  let totalItemsSaved = 0;
  let totalAlertsCreated = 0;
  let totalCacheHits = 0;
  let totalApiCalls = 0;

  for (const kw of keywords) {
    if (
      params.executionType === "scheduled_scan" &&
      kw.next_run_at &&
      new Date(kw.next_run_at).getTime() > Date.now()
    ) {
      continue;
    }

    scannedKeywords += 1;

    const [{ data: profile }, { data: marketplaces }, { data: sources }] = await Promise.all([
      admin.from("profiles").select("radar_settings").eq("id", kw.user_id).maybeSingle(),
      admin
        .from("marketplaces")
        .select("id, slug, name, is_active")
        .eq("user_id", kw.user_id)
        .eq("is_active", true),
      admin
        .from("marketplace_sources")
        .select("*")
        .eq("user_id", kw.user_id)
        .eq("is_enabled", true),
    ]);

    const settings = mergeRadarSettings(profile?.radar_settings);
    const targetMarketplaces = (marketplaces ?? []).filter(
      (m) =>
        (m.slug === "mercadolivre" || m.slug === "shopee" || m.slug === "amazon") &&
        (!kw.marketplace_id || kw.marketplace_id === m.id)
    );

    for (const mkt of targetMarketplaces) {
      const slug = mkt.slug as "mercadolivre" | "shopee" | "amazon";
      const source = (sources ?? []).find((s) => s.marketplace_id === mkt.id) ?? null;
      const cacheTtlMin = source?.cache_ttl_minutes ?? 60;
      const maxReqPerHour = source?.max_requests_per_hour ?? 25;
      const cacheKey = `${slug}:${kw.keyword.toLowerCase()}:${kw.category ?? ""}:${kw.min_price ?? ""}:${kw.max_price ?? ""}`;

      // Verificação de cache TTL para evitar consultas redundantes
      const cacheCutoff = new Date(Date.now() - cacheTtlMin * 60 * 1000).toISOString();
      const { data: recentSearch } = await admin
        .from("radar_searches")
        .select("id")
        .eq("user_id", kw.user_id)
        .eq("cache_key", cacheKey)
        .eq("status", "completed")
        .gte("executed_at", cacheCutoff)
        .limit(1)
        .maybeSingle();

      if (recentSearch && params.executionType === "scheduled_scan") {
        totalCacheHits += 1;
        await admin.from("radar_searches").insert({
          user_id: kw.user_id,
          monitored_keyword_id: kw.id,
          marketplace_id: mkt.id,
          query_keyword: kw.keyword,
          query_category: kw.category,
          cache_key: cacheKey,
          cache_hit: true,
          status: "skipped_cache",
          results_count: 0,
          new_discoveries_count: 0,
        });
        continue;
      }

      // Verificação de limite por hora por marketplace
      if (
        source &&
        source.requests_window_reset_at &&
        new Date(source.requests_window_reset_at).getTime() > Date.now() &&
        source.requests_window_count >= maxReqPerHour
      ) {
        notes.push(`${mkt.name}: limite horário (${maxReqPerHour} req/h) atingido.`);
        await admin.from("radar_execution_logs").insert({
          user_id: kw.user_id,
          marketplace_id: mkt.id,
          source_id: source.id,
          execution_type: params.executionType,
          status: "rate_limited",
          error_message: `Limite horário de ${maxReqPerHour} consultas atingido.`,
        });
        continue;
      }

      const startedAt = new Date().toISOString();
      const connRes = await runMarketplaceConnector(slug, {
        keyword: kw.keyword,
        category: kw.category,
        minPrice: kw.min_price,
        maxPrice: kw.max_price,
        limit: 10,
      });

      totalApiCalls += connRes.apiCallsMade;

      if (source) {
        const windowExpired =
          !source.requests_window_reset_at ||
          new Date(source.requests_window_reset_at).getTime() <= Date.now();
        await admin
          .from("marketplace_sources")
          .update({
            requests_window_count: windowExpired
              ? connRes.apiCallsMade
              : Number(source.requests_window_count ?? 0) + connRes.apiCallsMade,
            requests_window_reset_at: windowExpired
              ? new Date(Date.now() + 60 * 60 * 1000).toISOString()
              : source.requests_window_reset_at,
            last_synced_at: new Date().toISOString(),
            last_status:
              connRes.status === "success"
                ? "ready"
                : connRes.status === "not_configured"
                  ? "not_configured"
                  : connRes.status === "rate_limited"
                    ? "rate_limited"
                    : "error",
            last_error: connRes.ok ? null : connRes.message,
          })
          .eq("id", source.id);
      }

      if (!connRes.ok) {
        notes.push(`${mkt.name} ("${kw.keyword}"): ${connRes.message}`);
        await admin.from("radar_searches").insert({
          user_id: kw.user_id,
          monitored_keyword_id: kw.id,
          marketplace_id: mkt.id,
          query_keyword: kw.keyword,
          query_category: kw.category,
          cache_key: cacheKey,
          status:
            connRes.status === "not_configured"
              ? "not_configured"
              : connRes.status === "rate_limited"
                ? "rate_limited"
                : "failed",
          error_message: connRes.message,
        });
        await admin.from("radar_execution_logs").insert({
          user_id: kw.user_id,
          marketplace_id: mkt.id,
          source_id: source?.id ?? null,
          execution_type: params.executionType,
          status:
            connRes.status === "not_configured"
              ? "not_configured"
              : connRes.status === "rate_limited"
                ? "rate_limited"
                : "error",
          api_calls_count: connRes.apiCallsMade,
          error_message: connRes.message,
          started_at: startedAt,
          finished_at: new Date().toISOString(),
        });
        continue;
      }

      let savedForThisRun = 0;
      let alertsForThisRun = 0;

      for (const raw of connRes.items) {
        if (
          kw.min_discount_percent !== null &&
          (computeVerifiedDiscount(raw.currentPrice, raw.sourcePreviousPrice) ?? 0) <
            kw.min_discount_percent
        ) {
          continue;
        }
        const persisted = await upsertOfferDiscoveryAndScore({
          admin,
          userId: kw.user_id,
          marketplaceId: mkt.id,
          marketplaceSlug: slug,
          sourceId: source?.id ?? null,
          monitoredKeywordId: kw.id,
          raw,
          settings,
        });
        if (persisted.saved) savedForThisRun += 1;
        alertsForThisRun += persisted.alertsCreated;
      }

      totalItemsScanned += connRes.items.length;
      totalItemsSaved += savedForThisRun;
      totalAlertsCreated += alertsForThisRun;

      await admin.from("radar_searches").insert({
        user_id: kw.user_id,
        monitored_keyword_id: kw.id,
        marketplace_id: mkt.id,
        query_keyword: kw.keyword,
        query_category: kw.category,
        cache_key: cacheKey,
        status: "completed",
        results_count: connRes.items.length,
        new_discoveries_count: savedForThisRun,
      });

      await admin.from("radar_execution_logs").insert({
        user_id: kw.user_id,
        marketplace_id: mkt.id,
        source_id: source?.id ?? null,
        execution_type: params.executionType,
        status: "success",
        items_scanned: connRes.items.length,
        items_saved: savedForThisRun,
        alerts_created: alertsForThisRun,
        api_calls_count: connRes.apiCallsMade,
        started_at: startedAt,
        finished_at: new Date().toISOString(),
      });
    }

    const nextRunIso = new Date(
      Date.now() + Number(kw.interval_minutes ?? 240) * 60 * 1000
    ).toISOString();
    await admin
      .from("monitored_keywords")
      .update({ last_run_at: nowIso, next_run_at: nextRunIso })
      .eq("id", kw.id);
  }

  return {
    ok: true,
    scannedKeywords,
    itemsScanned: totalItemsScanned,
    itemsSaved: totalItemsSaved,
    alertsCreated: totalAlertsCreated,
    cacheHits: totalCacheHits,
    apiCalls: totalApiCalls,
    notes,
  };
}

export async function upsertOfferDiscoveryAndScore(params: {
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
  userId: string;
  marketplaceId: string;
  marketplaceSlug: string;
  sourceId: string | null;
  monitoredKeywordId: string | null;
  raw: DiscoveredOfferRaw;
  settings: RadarSettings;
}): Promise<{ saved: boolean; offerId: string | null; alertsCreated: number }> {
  const { admin, raw } = params;
  const nowIso = new Date().toISOString();
  const discountPercent = computeVerifiedDiscount(raw.currentPrice, raw.sourcePreviousPrice);

  const { data: existing } = await admin
    .from("offer_discoveries")
    .select("id")
    .eq("user_id", params.userId)
    .eq("canonical_key", raw.canonicalKey)
    .maybeSingle();

  let offerId = existing?.id ?? null;

  if (offerId) {
    await admin
      .from("offer_discoveries")
      .update({
        title: raw.title,
        description: raw.description,
        category: raw.category,
        image_url: raw.imageUrl,
        original_url: raw.originalUrl,
        ...(raw.affiliateUrl ? { affiliate_url: raw.affiliateUrl } : {}),
        current_price: raw.currentPrice,
        source_previous_price: raw.sourcePreviousPrice,
        discount_percent: discountPercent,
        shipping_cost: raw.shippingCost,
        free_shipping: raw.freeShipping,
        commission_rate: raw.commissionRate,
        availability_status: raw.availability,
        expires_at: raw.expiresAt,
        data_fetched_at: nowIso,
      })
      .eq("id", offerId);
  } else {
    const { data: inserted } = await admin
      .from("offer_discoveries")
      .insert({
        user_id: params.userId,
        marketplace_id: params.marketplaceId,
        source_id: params.sourceId,
        monitored_keyword_id: params.monitoredKeywordId,
        canonical_key: raw.canonicalKey,
        external_product_id: raw.externalProductId,
        title: raw.title,
        description: raw.description,
        category: raw.category,
        image_url: raw.imageUrl,
        original_url: raw.originalUrl,
        affiliate_url: raw.affiliateUrl,
        current_price: raw.currentPrice,
        source_previous_price: raw.sourcePreviousPrice,
        discount_percent: discountPercent,
        shipping_cost: raw.shippingCost,
        free_shipping: raw.freeShipping,
        currency: raw.currency,
        commission_rate: raw.commissionRate,
        availability_status: raw.availability,
        source_type: raw.sourceType,
        status: "new",
        expires_at: raw.expiresAt,
        data_fetched_at: nowIso,
      })
      .select("id")
      .single();

    offerId = inserted?.id ?? null;
  }

  if (!offerId) return { saved: false, offerId: null, alertsCreated: 0 };

  // Registra histórico observado se houver preço atual válido
  if (raw.currentPrice !== null) {
    await admin.from("price_history").insert({
      user_id: params.userId,
      offer_discovery_id: offerId,
      marketplace_id: params.marketplaceId,
      current_price: raw.currentPrice,
      source_previous_price: raw.sourcePreviousPrice,
      shipping_cost: raw.shippingCost,
      coupon_code: raw.couponCode,
      discount_percent: discountPercent,
      source_type: raw.sourceType,
      recorded_at: nowIso,
    });
  }

  // Registra cupom se presente
  let couponId: string | null = null;
  if (raw.couponCode) {
    const { data: couponRow } = await admin
      .from("coupons")
      .insert({
        user_id: params.userId,
        marketplace_id: params.marketplaceId,
        offer_discovery_id: offerId,
        code: raw.couponCode,
        source_type: raw.sourceType,
        is_verified: raw.sourceType === "official_api",
        is_active: true,
      })
      .select("id")
      .single();
    couponId = couponRow?.id ?? null;
  }

  // Recalcula estatísticas de histórico observado + pontuação explicável 0–100
  const { data: historyRows } = await admin
    .from("price_history")
    .select("current_price, recorded_at")
    .eq("offer_discovery_id", offerId)
    .order("recorded_at", { ascending: true });

  const comparison = analyzePriceHistory({
    currentPrice: raw.currentPrice,
    sourcePreviousPrice: raw.sourcePreviousPrice,
    historyPoints: (historyRows ?? []).map((h) => ({
      price: Number(h.current_price),
      recordedAt: h.recorded_at,
    })),
    dataFetchedAt: nowIso,
    expiresAt: raw.expiresAt,
  });

  const score = calculateOfferScore({
    title: raw.title,
    category: raw.category,
    imageUrl: raw.imageUrl,
    affiliateUrl: raw.affiliateUrl,
    sourceType: raw.sourceType,
    availability: raw.availability,
    hasActiveCoupon: Boolean(raw.couponCode),
    commissionRate: raw.commissionRate,
    priceComparison: comparison,
    settings: params.settings,
  });

  await admin
    .from("offer_discoveries")
    .update({
      observed_lowest_price: comparison.observedMinPrice,
      observed_highest_price: comparison.observedMaxPrice,
      observed_points_count: comparison.observedPointsCount,
      last_scored_at: nowIso,
    })
    .eq("id", offerId);

  await admin.from("offer_scores").upsert(
    {
      user_id: params.userId,
      offer_discovery_id: offerId,
      total_score: score.totalScore,
      classification: score.classification,
      factors: score.factors,
      weights_snapshot: params.settings.scoring_weights,
      scored_at: nowIso,
    },
    { onConflict: "offer_discovery_id" }
  );

  // Avalia alertas inteligentes
  const alertCandidates = evaluateRadarAlertTriggers({
    offerTitle: raw.title,
    marketplaceSlug: params.marketplaceSlug,
    category: raw.category,
    currentPrice: raw.currentPrice,
    discountPercent,
    totalScore: score.totalScore,
    hasActiveCoupon: Boolean(raw.couponCode),
    couponCode: raw.couponCode,
    expiresAt: raw.expiresAt,
    settings: params.settings,
  });

  let alertsCreated = 0;
  for (const alert of alertCandidates) {
    const { data: dupAlert } = await admin
      .from("radar_alerts")
      .select("id")
      .eq("user_id", params.userId)
      .eq("offer_discovery_id", offerId)
      .eq("alert_type", alert.alertType)
      .eq("is_read", false)
      .limit(1)
      .maybeSingle();

    if (!dupAlert) {
      await admin.from("radar_alerts").insert({
        user_id: params.userId,
        offer_discovery_id: offerId,
        coupon_id: alert.alertType === "coupon_found" ? couponId : null,
        alert_type: alert.alertType,
        severity: alert.severity,
        title: alert.title,
        message: alert.message,
      });
      alertsCreated += 1;
    }
  }

  return { saved: true, offerId, alertsCreated };
}
