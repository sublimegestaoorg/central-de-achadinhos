import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { getClickTrackingPolicy } from "@/lib/analytics/click-policy";
import type { MarketplaceSlug } from "@/types/database";

/**
 * Rota de acompanhamento de cliques (sem PII, sem IP, sem cookies invasivos).
 * Respeita estritamente as políticas dos programas de afiliados:
 * - Bloqueia redirecionamento intermediário para Amazon Associados (proibido mascarar links).
 * - Preserva 100% do `raw_affiliate_url` original sem alterar parâmetros de afiliado.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ linkId: string }> }
) {
  const { linkId } = await context.params;
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json({ ok: false, message: "Serviço indisponível." }, { status: 503 });
  }

  const { data: link } = await admin
    .from("affiliate_links")
    .select(
      "id, user_id, product_id, marketplace_id, affiliate_url, raw_affiliate_url, clicks_count, is_active, marketplaces(slug)"
    )
    .eq("id", linkId)
    .eq("is_active", true)
    .maybeSingle();

  if (!link) {
    return NextResponse.json({ ok: false, message: "Link não encontrado." }, { status: 404 });
  }

  const mkt = link.marketplaces as unknown as { slug: MarketplaceSlug } | null;
  const policy = getClickTrackingPolicy(mkt?.slug ?? "other");

  if (!policy.directRedirectAllowed) {
    return NextResponse.json(
      {
        ok: false,
        message: policy.policySummary,
      },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const campaignCode = searchParams.get("camp")?.slice(0, 60) || null;
  const channelSource = searchParams.get("ch")?.slice(0, 40) || null;

  // Registra apenas evento agregado sem PII (sem IP, sem user-agent, sem cookies pessoais)
  await Promise.all([
    admin.from("analytics_events").insert({
      user_id: link.user_id,
      marketplace_id: link.marketplace_id,
      product_id: link.product_id,
      affiliate_link_id: link.id,
      event_type: "click",
      campaign_code: campaignCode,
      channel_source: channelSource,
      metric_origin: "system_tracked",
      event_count: 1,
    }),
    admin
      .from("affiliate_links")
      .update({
        clicks_count: Number(link.clicks_count ?? 0) + 1,
        last_clicked_at: new Date().toISOString(),
      })
      .eq("id", link.id),
  ]);

  const targetUrl = link.raw_affiliate_url || link.affiliate_url;
  return NextResponse.redirect(targetUrl, { status: 302 });
}
