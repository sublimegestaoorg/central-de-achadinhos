"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { computeReportRowFingerprint } from "@/lib/analytics/report-parser";
import { generateDeterministicRecommendations } from "@/lib/analytics/metrics";
import type {
  ChannelFormatKey,
  CommissionStatus,
  RecommendationStatus,
} from "@/types/analytics";

export interface AnalyticsActionResult {
  ok: boolean;
  message: string;
}

async function getAuth() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { error: "Supabase não configurado." as const };
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Sessão expirada." as const };
  return { supabase, user };
}

const manualFinancialSchema = z.object({
  marketplace_id: z.string().uuid(),
  product_id: z.string().uuid().nullable().optional(),
  product_title: z.string().trim().min(2, "Informe o nome do produto.").max(180),
  sale_date: z.string().min(8, "Informe a data da venda."),
  approval_date: z.string().optional().default(""),
  payment_date: z.string().optional().default(""),
  sale_amount: z.number().nonnegative(),
  commission_amount: z.number().nonnegative(),
  status: z.enum(["estimated", "pending", "approved", "paid", "cancelled"]),
  notes: z.string().trim().max(400).optional().default(""),
});

export async function createManualFinancialRecordAction(
  input: z.infer<typeof manualFinancialSchema>
): Promise<AnalyticsActionResult> {
  const ctx = await getAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = manualFinancialSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const d = parsed.data;
  const { data: mkt } = await ctx.supabase
    .from("marketplaces")
    .select("slug")
    .eq("id", d.marketplace_id)
    .eq("user_id", ctx.user.id)
    .single();

  if (!mkt) return { ok: false, message: "Marketplace não encontrado." };

  const saleIso = new Date(`${d.sale_date}T12:00:00-03:00`).toISOString();
  const fp = computeReportRowFingerprint({
    marketplaceSlug: mkt.slug,
    externalOrderId: `MANUAL-${Date.now()}`,
    saleDateIso: saleIso,
    productTitle: d.product_title,
    orderAmount: d.sale_amount,
    commissionAmount: d.commission_amount,
  });

  const { data: sale } = await ctx.supabase
    .from("affiliate_sales")
    .insert({
      user_id: ctx.user.id,
      marketplace_id: d.marketplace_id,
      product_id: d.product_id ?? null,
      row_fingerprint: fp,
      product_title_snapshot: d.product_title,
      quantity: 1,
      order_amount: d.sale_amount,
      sale_status:
        d.status === "cancelled"
          ? "cancelled"
          : d.status === "approved" || d.status === "paid"
            ? "approved"
            : "pending",
      sale_date: saleIso,
      approved_date: d.approval_date ? new Date(`${d.approval_date}T12:00:00-03:00`).toISOString() : null,
      data_origin: "manual",
      attribution_verified: true,
    })
    .select("id")
    .single();

  const { error } = await ctx.supabase.from("affiliate_commissions").insert({
    user_id: ctx.user.id,
    marketplace_id: d.marketplace_id,
    affiliate_sale_id: sale?.id ?? null,
    product_id: d.product_id ?? null,
    row_fingerprint: fp,
    product_title_snapshot: d.product_title,
    sale_amount: d.sale_amount,
    commission_amount: d.commission_amount,
    status: d.status,
    sale_date: saleIso,
    approval_date: d.approval_date ? new Date(`${d.approval_date}T12:00:00-03:00`).toISOString() : null,
    payment_date: d.payment_date ? new Date(`${d.payment_date}T12:00:00-03:00`).toISOString() : null,
    data_origin: "manual",
    notes: d.notes || null,
  });

  if (error) return { ok: false, message: "Erro ao registrar lançamento financeiro." };
  revalidatePath("/relatorios");
  return { ok: true, message: "Registro financeiro salvo com sucesso." };
}

export async function updateCommissionStatusAction(
  commissionId: string,
  status: CommissionStatus
): Promise<AnalyticsActionResult> {
  const ctx = await getAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { status };
  if (status === "approved") patch.approval_date = nowIso;
  if (status === "paid") patch.payment_date = nowIso;

  const { error } = await ctx.supabase
    .from("affiliate_commissions")
    .update(patch)
    .eq("id", commissionId)
    .eq("user_id", ctx.user.id);

  if (error) return { ok: false, message: "Erro ao atualizar situação da comissão." };
  revalidatePath("/relatorios");
  return { ok: true, message: "Situação da comissão conciliada." };
}

export async function recordManualChannelMetricsAction(input: {
  format_key: ChannelFormatKey;
  metric_date: string;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  clicks: number | null;
  attributed_sales: number | null;
  notes?: string;
}): Promise<AnalyticsActionResult> {
  const ctx = await getAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase.from("channel_insights").insert({
    user_id: ctx.user.id,
    format_key: input.format_key,
    metric_date: input.metric_date || new Date().toISOString().slice(0, 10),
    reach: input.reach,
    impressions: input.impressions,
    views: input.views,
    likes: input.likes,
    comments: input.comments,
    shares: input.shares,
    saves: input.saves,
    clicks: input.clicks,
    attributed_sales: input.attributed_sales,
    metric_origin: "manual",
    notes: input.notes?.trim() || null,
  });

  if (error) return { ok: false, message: "Erro ao registrar métricas do canal." };
  revalidatePath("/relatorios");
  return { ok: true, message: "Métricas manuais do canal registradas." };
}

export async function refreshRecommendationsAction(): Promise<AnalyticsActionResult> {
  const ctx = await getAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };
  const { supabase, user } = ctx;

  const [prodsRes, linksRes, salesRes, commsRes, mktsRes, offersRes, chRes] = await Promise.all([
    supabase
      .from("products")
      .select("id, title, status, marketplace_id, last_synced_at")
      .eq("user_id", user.id),
    supabase.from("affiliate_links").select("product_id, clicks_count").eq("user_id", user.id),
    supabase.from("affiliate_sales").select("product_id, marketplace_id, sale_status").eq("user_id", user.id),
    supabase
      .from("affiliate_commissions")
      .select("product_id, marketplace_id, commission_amount, status")
      .eq("user_id", user.id),
    supabase.from("marketplaces").select("id, name").eq("user_id", user.id),
    supabase
      .from("offer_discoveries")
      .select("id, title, status, discount_percent, marketplace_id")
      .eq("user_id", user.id),
    supabase.from("channel_insights").select("*").eq("user_id", user.id),
  ]);

  const clicksMap = new Map<string, number>();
  for (const l of linksRes.data ?? []) {
    clicksMap.set(l.product_id, (clicksMap.get(l.product_id) ?? 0) + Number(l.clicks_count ?? 0));
  }

  const productMetrics = (prodsRes.data ?? []).map((p) => {
    const pSales = (salesRes.data ?? []).filter(
      (s) => s.product_id === p.id && s.sale_status !== "cancelled"
    );
    const pComm = (commsRes.data ?? [])
      .filter((c) => c.product_id === p.id && c.status !== "cancelled")
      .reduce((acc, c) => acc + Number(c.commission_amount ?? 0), 0);
    return {
      id: p.id,
      title: p.title,
      status: p.status,
      marketplace_id: p.marketplace_id,
      clicks: clicksMap.get(p.id) ?? 0,
      salesCount: pSales.length,
      commissionTotal: pComm,
      lastSyncedAt: p.last_synced_at,
    };
  });

  const mktTotals = (mktsRes.data ?? []).map((m) => ({
    id: m.id,
    name: m.name,
    salesCount: (salesRes.data ?? []).filter(
      (s) => s.marketplace_id === m.id && s.sale_status !== "cancelled"
    ).length,
    approvedCommission: (commsRes.data ?? [])
      .filter(
        (c) =>
          c.marketplace_id === m.id && (c.status === "approved" || c.status === "paid")
      )
      .reduce((acc, c) => acc + Number(c.commission_amount ?? 0), 0),
  }));

  const offers = offersRes.data ?? [];
  const candidates = generateDeterministicRecommendations({
    products: productMetrics,
    expiredOffers: offers
      .filter((o) => o.status === "expired")
      .map((o) => ({ id: o.id, title: o.title, marketplace_id: o.marketplace_id })),
    priceDropOffers: offers
      .filter((o) => o.status !== "expired" && (o.discount_percent ?? 0) >= 20)
      .map((o) => ({
        id: o.id,
        title: o.title,
        discount: Number(o.discount_percent ?? 0),
        marketplace_id: o.marketplace_id,
      })),
    marketplaceTotals: mktTotals,
    channelInsights: (chRes.data ?? []) as never[],
  });

  let created = 0;
  for (const rec of candidates) {
    const { data: exists } = await supabase
      .from("ai_recommendations")
      .select("id")
      .eq("user_id", user.id)
      .eq("title", rec.title)
      .eq("status", "pending")
      .limit(1)
      .maybeSingle();

    if (!exists) {
      await supabase.from("ai_recommendations").insert({
        user_id: user.id,
        recommendation_type: rec.recommendation_type,
        title: rec.title,
        description: rec.description,
        suggested_action: rec.suggested_action,
        supporting_metrics: rec.supporting_metrics,
        product_id: rec.product_id ?? null,
        marketplace_id: rec.marketplace_id ?? null,
        priority: rec.priority,
        status: "pending",
      });
      created += 1;
    }
  }

  revalidatePath("/relatorios");
  return {
    ok: true,
    message:
      created > 0
        ? `${created} nova(s) recomendação(ões) gerada(s) a partir dos seus dados reais.`
        : "Recomendações já estão atualizadas com os dados atuais.",
  };
}

export async function updateRecommendationStatusAction(
  id: string,
  status: RecommendationStatus
): Promise<AnalyticsActionResult> {
  const ctx = await getAuth();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("ai_recommendations")
    .update({
      status,
      acted_at: status === "pending" ? null : new Date().toISOString(),
    })
    .eq("id", id)
    .eq("user_id", ctx.user.id);

  if (error) return { ok: false, message: "Erro ao atualizar recomendação." };
  revalidatePath("/relatorios");
  return { ok: true, message: "Status da recomendação atualizado." };
}
