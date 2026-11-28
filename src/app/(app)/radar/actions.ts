"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recordAuditLog } from "@/lib/supabase/workspace";
import {
  analyzeAffiliateLink,
  buildCanonicalKeyForProduct,
} from "@/lib/marketplaces/link-analyzer";
import { analyzePriceHistory, computeVerifiedDiscount } from "@/lib/radar/price-comparator";
import { calculateOfferScore, evaluateRadarAlertTriggers } from "@/lib/radar/scoring";
import { DEFAULT_RADAR_SETTINGS, type OfferDiscoveryStatus, type RadarSettings } from "@/types/radar";
import type { MarketplaceSlug } from "@/types/database";

export interface RadarActionResult<T = undefined> {
  ok: boolean;
  message: string;
  data?: T;
}

async function getRadarAuth() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { error: "Supabase não configurado." as const };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada." as const };
  return { supabase, user };
}

const keywordSchema = z.object({
  id: z.string().uuid().optional(),
  marketplace_id: z.string().uuid().nullable().optional(),
  keyword: z.string().trim().min(2, "Informe a palavra-chave (mín. 2 caracteres).").max(100),
  category: z.string().trim().max(80).optional().default(""),
  min_price: z.number().nonnegative().nullable().optional(),
  max_price: z.number().nonnegative().nullable().optional(),
  min_discount_percent: z.number().int().min(0).max(95).nullable().optional(),
  only_with_coupon: z.boolean().default(false),
  sort_preference: z.enum(["relevance", "discount", "price_asc", "popularity"]).default("relevance"),
  interval_minutes: z.number().int().min(30).max(10080).default(240),
  priority: z.enum(["low", "normal", "high"]).default("normal"),
});

export async function upsertMonitoredKeywordAction(
  input: z.infer<typeof keywordSchema>
): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = keywordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const d = parsed.data;
  const payload = {
    user_id: ctx.user.id,
    marketplace_id: d.marketplace_id ?? null,
    keyword: d.keyword,
    category: d.category || null,
    min_price: d.min_price ?? null,
    max_price: d.max_price ?? null,
    min_discount_percent: d.min_discount_percent ?? null,
    only_with_coupon: d.only_with_coupon,
    sort_preference: d.sort_preference,
    interval_minutes: d.interval_minutes,
    priority: d.priority,
  };

  const { error } = d.id
    ? await ctx.supabase
        .from("monitored_keywords")
        .update(payload)
        .eq("id", d.id)
        .eq("user_id", ctx.user.id)
    : await ctx.supabase.from("monitored_keywords").insert({ ...payload, is_active: true });

  if (error) return { ok: false, message: "Erro ao salvar pesquisa monitorada." };

  revalidatePath("/radar");
  return { ok: true, message: "Pesquisa monitorada salva com sucesso." };
}

export async function toggleMonitoredKeywordAction(
  id: string,
  isActive: boolean
): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("monitored_keywords")
    .update({ is_active: isActive })
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  if (error) return { ok: false, message: "Erro ao atualizar status da pesquisa." };
  revalidatePath("/radar");
  return { ok: true, message: isActive ? "Monitoramento reativado." : "Monitoramento pausado." };
}

export async function deleteMonitoredKeywordAction(id: string): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("monitored_keywords")
    .delete()
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  if (error) return { ok: false, message: "Erro ao excluir pesquisa monitorada." };
  revalidatePath("/radar");
  return { ok: true, message: "Pesquisa excluída." };
}

const manualOpportunitySchema = z.object({
  marketplace_id: z.string().uuid("Selecione o marketplace."),
  title: z.string().trim().min(3, "Informe o nome do produto.").max(180),
  description: z.string().trim().max(1200).optional().default(""),
  category: z.string().trim().max(80).optional().default(""),
  original_url: z.string().trim().url("Informe uma URL válida do produto."),
  affiliate_url: z.string().trim().url("Link de afiliado inválido.").optional().or(z.literal("")),
  image_url: z.string().trim().url("URL de imagem inválida.").optional().or(z.literal("")),
  current_price: z.number().nonnegative().nullable(),
  source_previous_price: z.number().nonnegative().nullable().optional(),
  shipping_cost: z.number().nonnegative().nullable().optional(),
  coupon_code: z.string().trim().max(60).optional().default(""),
  expires_at: z.string().optional().default(""),
});

export async function createManualOpportunityAction(
  input: z.infer<typeof manualOpportunitySchema>
): Promise<RadarActionResult<{ offerId: string }>> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = manualOpportunitySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Revise os campos da oferta." };
  }

  const d = parsed.data;
  const { supabase, user } = ctx;

  const [{ data: marketplace }, { data: profile }] = await Promise.all([
    supabase
      .from("marketplaces")
      .select("id, slug, name")
      .eq("id", d.marketplace_id)
      .eq("user_id", user.id)
      .single(),
    supabase.from("profiles").select("radar_settings").eq("id", user.id).maybeSingle(),
  ]);

  if (!marketplace) return { ok: false, message: "Marketplace não encontrado." };

  const analyzed = analyzeAffiliateLink(d.affiliate_url || d.original_url);
  const canonicalKey = buildCanonicalKeyForProduct(
    marketplace.slug as MarketplaceSlug,
    analyzed.externalProductId,
    d.original_url
  );
  const nowIso = new Date().toISOString();
  const discountPercent = computeVerifiedDiscount(d.current_price, d.source_previous_price ?? null);
  const expiresIso = d.expires_at ? new Date(d.expires_at).toISOString() : null;

  const { data: existing } = await supabase
    .from("offer_discoveries")
    .select("id")
    .eq("user_id", user.id)
    .eq("canonical_key", canonicalKey)
    .maybeSingle();

  let offerId = existing?.id ?? null;
  if (offerId) {
    await supabase
      .from("offer_discoveries")
      .update({
        title: d.title,
        description: d.description || null,
        category: d.category || null,
        image_url: d.image_url || null,
        original_url: d.original_url,
        affiliate_url: d.affiliate_url || null,
        current_price: d.current_price,
        source_previous_price: d.source_previous_price ?? null,
        discount_percent: discountPercent,
        shipping_cost: d.shipping_cost ?? null,
        expires_at: expiresIso,
        data_fetched_at: nowIso,
      })
      .eq("id", offerId);
  } else {
    const { data: inserted, error: insErr } = await supabase
      .from("offer_discoveries")
      .insert({
        user_id: user.id,
        marketplace_id: marketplace.id,
        canonical_key: canonicalKey,
        external_product_id: analyzed.externalProductId,
        title: d.title,
        description: d.description || null,
        category: d.category || null,
        image_url: d.image_url || null,
        original_url: d.original_url,
        affiliate_url: d.affiliate_url || null,
        current_price: d.current_price,
        source_previous_price: d.source_previous_price ?? null,
        discount_percent: discountPercent,
        shipping_cost: d.shipping_cost ?? null,
        availability_status: "in_stock",
        source_type: "manual",
        status: "new",
        expires_at: expiresIso,
        data_fetched_at: nowIso,
      })
      .select("id")
      .single();

    if (insErr || !inserted) {
      return { ok: false, message: "Não foi possível salvar a oportunidade no Radar." };
    }
    offerId = inserted.id;
  }

  if (d.current_price !== null) {
    await supabase.from("price_history").insert({
      user_id: user.id,
      offer_discovery_id: offerId,
      marketplace_id: marketplace.id,
      current_price: d.current_price,
      source_previous_price: d.source_previous_price ?? null,
      shipping_cost: d.shipping_cost ?? null,
      coupon_code: d.coupon_code || null,
      discount_percent: discountPercent,
      source_type: "manual",
      recorded_at: nowIso,
    });
  }

  let couponId: string | null = null;
  if (d.coupon_code) {
    const { data: cRow } = await supabase
      .from("coupons")
      .insert({
        user_id: user.id,
        marketplace_id: marketplace.id,
        offer_discovery_id: offerId,
        code: d.coupon_code,
        source_type: "manual",
        is_verified: true,
        is_active: true,
      })
      .select("id")
      .single();
    couponId = cRow?.id ?? null;
  }

  const { data: hist } = await supabase
    .from("price_history")
    .select("current_price, recorded_at")
    .eq("offer_discovery_id", offerId)
    .order("recorded_at", { ascending: true });

  const settings: RadarSettings = {
    ...DEFAULT_RADAR_SETTINGS,
    ...((profile?.radar_settings as Partial<RadarSettings> | null) ?? {}),
  };

  const priceSummary = analyzePriceHistory({
    currentPrice: d.current_price,
    sourcePreviousPrice: d.source_previous_price ?? null,
    historyPoints: (hist ?? []).map((h) => ({
      price: Number(h.current_price),
      recordedAt: h.recorded_at,
    })),
    dataFetchedAt: nowIso,
    expiresAt: expiresIso,
  });

  const computedScore = calculateOfferScore({
    title: d.title,
    category: d.category || null,
    imageUrl: d.image_url || null,
    affiliateUrl: d.affiliate_url || null,
    sourceType: "manual",
    availability: "in_stock",
    hasActiveCoupon: Boolean(d.coupon_code),
    commissionRate: null,
    priceComparison: priceSummary,
    settings,
  });

  await supabase
    .from("offer_discoveries")
    .update({
      observed_lowest_price: priceSummary.observedMinPrice,
      observed_highest_price: priceSummary.observedMaxPrice,
      observed_points_count: priceSummary.observedPointsCount,
      last_scored_at: nowIso,
    })
    .eq("id", offerId);

  await supabase.from("offer_scores").upsert(
    {
      user_id: user.id,
      offer_discovery_id: offerId,
      total_score: computedScore.totalScore,
      classification: computedScore.classification,
      factors: computedScore.factors,
      weights_snapshot: settings.scoring_weights,
      scored_at: nowIso,
    },
    { onConflict: "offer_discovery_id" }
  );

  const alertCandidates = evaluateRadarAlertTriggers({
    offerTitle: d.title,
    marketplaceSlug: marketplace.slug,
    category: d.category || null,
    currentPrice: d.current_price,
    discountPercent,
    totalScore: computedScore.totalScore,
    hasActiveCoupon: Boolean(d.coupon_code),
    couponCode: d.coupon_code || null,
    expiresAt: expiresIso,
    settings,
  });

  for (const alert of alertCandidates) {
    await supabase.from("radar_alerts").insert({
      user_id: user.id,
      offer_discovery_id: offerId,
      coupon_id: alert.alertType === "coupon_found" ? couponId : null,
      alert_type: alert.alertType,
      severity: alert.severity,
      title: alert.title,
      message: alert.message,
    });
  }

  revalidatePath("/radar");
  return {
    ok: true,
    message: existing
      ? `Oferta já existente atualizada (sem duplicidade) · Nota ${computedScore.totalScore}/100.`
      : `Oportunidade registrada no Radar · Nota ${computedScore.totalScore}/100 (${computedScore.classificationLabel}).`,
    data: { offerId },
  };
}

export async function updateOfferStatusAction(
  offerId: string,
  status: OfferDiscoveryStatus,
  isFeatured?: boolean
): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const patch: Record<string, unknown> = { status };
  if (isFeatured !== undefined) patch.is_featured = isFeatured;

  const { error } = await ctx.supabase
    .from("offer_discoveries")
    .update(patch)
    .eq("id", offerId)
    .eq("user_id", ctx.user.id);

  if (error) return { ok: false, message: "Erro ao atualizar status da oferta." };
  revalidatePath("/radar");
  return { ok: true, message: "Oferta atualizada." };
}

/**
 * "Transformar em achadinho":
 * - Localiza ou cria produto em `public.products` mantendo histórico de origem (`origin_offer_id`)
 * - Preserva integralmente o link de afiliado em `public.affiliate_links`
 * - Cria rascunho de conteúdo vN na estrutura da Fase 2 (`public.product_contents`)
 * - Encaminha para revisão humana em `public.publication_jobs` (`pending_approval`) — NUNCA publica automaticamente!
 */
export async function convertOfferToAchadinhoAction(
  offerId: string,
  overrideAffiliateUrl?: string
): Promise<RadarActionResult<{ productId: string }>> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };
  const { supabase, user } = ctx;

  const { data: offer } = await supabase
    .from("offer_discoveries")
    .select("*, marketplaces(id, slug, name), coupons(code, is_active)")
    .eq("id", offerId)
    .eq("user_id", user.id)
    .single();

  if (!offer) return { ok: false, message: "Oferta não encontrada." };
  if (offer.status === "expired") {
    return { ok: false, message: "Oferta vencida não pode ser convertida em achadinho ativo." };
  }

  const finalAffiliateUrl = (overrideAffiliateUrl?.trim() || offer.affiliate_url || offer.original_url).trim();
  const analyzed = analyzeAffiliateLink(finalAffiliateUrl);
  const coupons = offer.coupons as unknown as Array<{ code: string; is_active: boolean }> | null;
  const activeCoupon = (coupons ?? []).find((c) => c.is_active)?.code ?? null;

  // Verifica se o produto já existe pela mesma canonical_key (previne duplicidade)
  const { data: existingProd } = await supabase
    .from("products")
    .select("id")
    .eq("user_id", user.id)
    .eq("canonical_key", offer.canonical_key)
    .maybeSingle();

  let productId = existingProd?.id ?? null;
  if (!productId) {
    const { data: createdProd, error: prodErr } = await supabase
      .from("products")
      .insert({
        user_id: user.id,
        marketplace_id: offer.marketplace_id,
        title: offer.title,
        description: offer.description,
        category: offer.category,
        external_product_id: offer.external_product_id,
        canonical_key: offer.canonical_key,
        original_url: offer.original_url,
        image_url: offer.image_url,
        original_price: offer.source_previous_price,
        promo_price: offer.current_price,
        discount_percent: offer.discount_percent,
        price_confirmed: offer.current_price !== null,
        image_permission_confirmed: false,
        data_source: offer.source_type === "official_api" ? "official_api" : "manual",
        last_synced_at: offer.data_fetched_at,
        currency: offer.currency || "BRL",
        coupon_code: activeCoupon,
        status: "active",
        origin_offer_id: offer.id,
        origin_metadata: {
          source_type: offer.source_type,
          discovered_at: offer.created_at,
          converted_at: new Date().toISOString(),
        },
      })
      .select("id")
      .single();

    if (prodErr || !createdProd) {
      return { ok: false, message: "Erro ao criar produto a partir da oferta do Radar." };
    }
    productId = createdProd.id;
  }

  // Vincula/preserva link de afiliado
  const { data: existingLink } = await supabase
    .from("affiliate_links")
    .select("id")
    .eq("user_id", user.id)
    .eq("product_id", productId)
    .limit(1)
    .maybeSingle();

  let affiliateLinkId = existingLink?.id ?? null;
  if (!affiliateLinkId) {
    const { data: createdLink } = await supabase
      .from("affiliate_links")
      .insert({
        user_id: user.id,
        product_id: productId,
        marketplace_id: offer.marketplace_id,
        affiliate_url: finalAffiliateUrl,
        raw_affiliate_url: finalAffiliateUrl,
        preserved_params: analyzed.preservedParams,
        is_active: true,
      })
      .select("id")
      .single();
    affiliateLinkId = createdLink?.id ?? null;
  }

  // Prepara nova versão de rascunho em product_contents (Fase 2)
  const { data: latestContent } = await supabase
    .from("product_contents")
    .select("version_number")
    .eq("user_id", user.id)
    .eq("product_id", productId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersion = (latestContent?.version_number ?? 0) + 1;
  const aiAnalysis = offer.ai_analysis as {
    suggested_title?: string;
    why_attention?: string;
    commercial_arguments?: string[];
  } | null;

  const suggestedTitle = aiAnalysis?.suggested_title || offer.title;
  const priceLine =
    offer.current_price !== null
      ? `Por R$ ${Number(offer.current_price).toFixed(2).replace(".", ",")}${
          offer.discount_percent ? ` (-${offer.discount_percent}%)` : ""
        }`
      : "Confira o preço atualizado no link oficial.";
  const couponLine = activeCoupon ? `Cupom: ${activeCoupon}` : "";
  const draftCaption = [
    suggestedTitle,
    priceLine,
    couponLine,
    aiAnalysis?.why_attention ?? "",
    "#publi · Link de afiliado — preço e estoque sujeitos a alteração.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const { data: createdContent } = await supabase
    .from("product_contents")
    .insert({
      user_id: user.id,
      product_id: productId,
      affiliate_link_id: affiliateLinkId,
      version_number: nextVersion,
      status: "pending_approval",
      commercial_title: suggestedTitle,
      short_description: offer.description || aiAnalysis?.why_attention || "",
      instagram_persuasive_text: (aiAnalysis?.commercial_arguments ?? []).join("\n"),
      instagram_caption: draftCaption,
      instagram_stories_text: `${suggestedTitle}\n${priceLine}\n#publi Link de afiliado`,
      whatsapp_status_text: `${suggestedTitle}\n${priceLine}\n#publi Link de afiliado`,
      whatsapp_group_message: `*${suggestedTitle}*\n${priceLine}\n${couponLine}\n${finalAffiliateUrl}\n_Link de afiliado — preço sujeito a alteração._`,
      hashtags: "#achadinhos #ofertas #publi",
      call_to_action: "Confira pelo link oficial",
      generation_source: aiAnalysis ? "hybrid" : "manual",
    })
    .select("id")
    .single();

  // Encaminha rascunho para a Central de Aprovação (nunca publica automaticamente!)
  const { data: defaultChannel } = await supabase
    .from("social_channels")
    .select("id")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .order("platform", { ascending: true })
    .limit(1)
    .maybeSingle();

  let jobId: string | null = null;
  if (defaultChannel) {
    const { data: job } = await supabase
      .from("publication_jobs")
      .insert({
        user_id: user.id,
        product_id: productId,
        affiliate_link_id: affiliateLinkId,
        social_channel_id: defaultChannel.id,
        product_content_id: createdContent?.id ?? null,
        status: "pending_approval",
        caption: draftCaption,
        template_name: `Radar → Achadinho v${nextVersion}`,
      })
      .select("id")
      .single();
    jobId = job?.id ?? null;
  }

  await supabase
    .from("offer_discoveries")
    .update({ status: "converted", converted_product_id: productId })
    .eq("id", offer.id)
    .eq("user_id", user.id);

  await recordAuditLog({
    userId: user.id,
    level: "audit",
    eventType: "radar_offer_converted_to_achadinho",
    message: `Oferta "${offer.title}" convertida em achadinho e encaminhada para Aprovação Humana (v${nextVersion}).`,
    publicationJobId: jobId,
    payload: { offer_id: offer.id, product_id: productId },
  });

  revalidatePath("/");
  revalidatePath("/radar");
  revalidatePath("/produtos");
  revalidatePath("/estudio");
  revalidatePath("/aprovacao");

  return {
    ok: true,
    message:
      "Oferta convertida em achadinho, conteúdo v" +
      nextVersion +
      " preparado e encaminhado para Aprovação Humana!",
    data: { productId },
  };
}

export async function addProductMonitoringAction(input: {
  marketplace_id: string;
  product_name: string;
  product_url: string;
  offer_discovery_id?: string | null;
  product_id?: string | null;
  target_price: number | null;
  min_discount_percent: number | null;
  last_observed_price: number | null;
  notes?: string;
}): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase.from("product_monitoring").insert({
    user_id: ctx.user.id,
    marketplace_id: input.marketplace_id,
    product_id: input.product_id ?? null,
    offer_discovery_id: input.offer_discovery_id ?? null,
    product_name: input.product_name.trim(),
    product_url: input.product_url.trim(),
    target_price: input.target_price,
    min_discount_percent: input.min_discount_percent,
    last_observed_price: input.last_observed_price,
    last_checked_at: new Date().toISOString(),
    status: "active",
    notes: input.notes?.trim() || null,
  });

  if (error) return { ok: false, message: "Erro ao adicionar produto ao monitoramento." };
  revalidatePath("/radar");
  return { ok: true, message: "Produto adicionado ao monitoramento individual." };
}

export async function recordMonitoredPriceCheckAction(
  monitoringId: string,
  observedPrice: number
): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };
  if (!Number.isFinite(observedPrice) || observedPrice <= 0) {
    return { ok: false, message: "Informe um preço observado válido." };
  }

  const { data: item } = await ctx.supabase
    .from("product_monitoring")
    .select("*")
    .eq("id", monitoringId)
    .eq("user_id", ctx.user.id)
    .single();

  if (!item) return { ok: false, message: "Monitoramento não encontrado." };

  const nowIso = new Date().toISOString();
  const prevPrice = item.last_observed_price !== null ? Number(item.last_observed_price) : null;
  const discountVsPrev = computeVerifiedDiscount(observedPrice, prevPrice);

  await ctx.supabase.from("price_history").insert({
    user_id: ctx.user.id,
    offer_discovery_id: item.offer_discovery_id,
    product_id: item.product_id,
    marketplace_id: item.marketplace_id,
    current_price: observedPrice,
    source_previous_price: prevPrice,
    discount_percent: discountVsPrev,
    source_type: "manual",
    recorded_at: nowIso,
  });

  const reachedTarget =
    item.target_price !== null && observedPrice <= Number(item.target_price);
  const reachedDiscount =
    item.min_discount_percent !== null &&
    discountVsPrev !== null &&
    discountVsPrev >= Number(item.min_discount_percent);

  await ctx.supabase
    .from("product_monitoring")
    .update({
      last_observed_price: observedPrice,
      last_checked_at: nowIso,
      status: reachedTarget || reachedDiscount ? "triggered" : item.status,
    })
    .eq("id", monitoringId);

  if (reachedTarget || reachedDiscount) {
    await ctx.supabase.from("radar_alerts").insert({
      user_id: ctx.user.id,
      product_monitoring_id: monitoringId,
      offer_discovery_id: item.offer_discovery_id,
      alert_type: "monitored_target_reached",
      severity: "urgent",
      title: `Meta atingida: ${item.product_name}`,
      message: `Preço observado em R$ ${observedPrice.toFixed(2).replace(".", ",")} atingiu o critério configurado no monitoramento individual.`,
    });
  }

  revalidatePath("/radar");
  return {
    ok: true,
    message:
      reachedTarget || reachedDiscount
        ? "Preço registrado no histórico e alerta disparado!"
        : "Novo ponto registrado no histórico de preços.",
  };
}

export async function toggleProductMonitoringAction(
  id: string,
  status: "active" | "paused"
): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  await ctx.supabase
    .from("product_monitoring")
    .update({ status })
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  revalidatePath("/radar");
  return { ok: true, message: status === "active" ? "Monitoramento ativado." : "Monitoramento pausado." };
}

export async function deleteProductMonitoringAction(id: string): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  await ctx.supabase
    .from("product_monitoring")
    .delete()
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  revalidatePath("/radar");
  return { ok: true, message: "Produto removido do monitoramento." };
}

export async function markRadarAlertReadAction(alertId: string): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  await ctx.supabase
    .from("radar_alerts")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("id", alertId)
    .eq("user_id", ctx.user.id);

  revalidatePath("/radar");
  return { ok: true, message: "Alerta marcado como lido." };
}

export async function markAllRadarAlertsReadAction(): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  await ctx.supabase
    .from("radar_alerts")
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq("user_id", ctx.user.id)
    .eq("is_read", false);

  revalidatePath("/radar");
  return { ok: true, message: "Todos os alertas foram marcados como lidos." };
}

export async function updateRadarSettingsAction(
  settings: RadarSettings
): Promise<RadarActionResult> {
  const ctx = await getRadarAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("profiles")
    .update({ radar_settings: settings })
    .eq("id", ctx.user.id);

  if (error) return { ok: false, message: "Erro ao salvar configurações do Radar." };
  revalidatePath("/radar");
  return { ok: true, message: "Pesos, alertas e orçamento de IA atualizados com sucesso." };
}
