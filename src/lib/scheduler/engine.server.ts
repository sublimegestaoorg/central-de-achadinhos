import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { evaluatePublicationCompliance } from "@/lib/compliance/validator";
import { loadDecryptedIntegrationToken } from "@/lib/security/vault.server";
import { publishToInstagramGraphApi } from "@/lib/social/instagram.server";
import { computeNextRetryIso } from "@/lib/scheduler/timezone";
import { buildPublicationIdempotencyKey } from "@/lib/scheduler/timezone.server";
import { logEvent } from "@/lib/logger";
import type {
  ComplianceRule,
  MarketplaceSlug,
  PublicationJobStatus,
  PublicationMediaType,
  SocialChannelType,
  SocialPlatform,
} from "@/types/database";

export interface ExecutePublishResult {
  ok: boolean;
  alreadyPublished?: boolean;
  externalPostId?: string;
  requiresAssistedAction?: boolean;
  error?: string;
  blockingIssues?: Array<{ code: string; message: string }>;
}

/**
 * Executa a publicação real de um publication_job com todas as travas obrigatórias:
 * 1. Idempotência (nunca publica duas vezes o mesmo job já confirmado).
 * 2. Aprovação humana explícita + integridade do hash pós-edição.
 * 3. Validação de regras de conformidade marketplace × canal.
 * 4. Despacho real via API oficial da Meta (Instagram) — nunca simula sucesso.
 */
export async function executePublicationJobById(params: {
  userId: string;
  publicationJobId: string;
  useAdminClient?: boolean;
}): Promise<ExecutePublishResult> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return {
      ok: false,
      error:
        "SUPABASE_SERVICE_ROLE_KEY não configurada no backend para acesso seguro ao cofre de tokens e execução da fila.",
    };
  }

  const { data: job, error: jobErr } = await admin
    .from("publication_jobs")
    .select(
      `id, user_id, product_id, affiliate_link_id, social_channel_id, status, media_type, caption,
       media_urls, approved_by, approved_content_hash, external_post_id, idempotency_key,
       products(id, title, marketplace_id, price_confirmed, promo_price, coupon_code, image_permission_confirmed, marketplaces(id, slug, name)),
       affiliate_links(id, affiliate_url),
       social_channels(id, name, platform, channel_type, social_account_id, connection_status)`
    )
    .eq("id", params.publicationJobId)
    .eq("user_id", params.userId)
    .single();

  if (jobErr || !job) {
    return { ok: false, error: "Publicação não encontrada." };
  }

  // Idempotência: impede publicação duplicada se já houver ID externo confirmado
  if (job.status === "published" && job.external_post_id) {
    return {
      ok: true,
      alreadyPublished: true,
      externalPostId: job.external_post_id,
    };
  }

  const product = job.products as unknown as {
    id: string;
    title: string;
    marketplace_id: string;
    price_confirmed: boolean;
    promo_price: number | null;
    coupon_code: string | null;
    image_permission_confirmed: boolean;
    marketplaces: { id: string; slug: MarketplaceSlug; name: string } | null;
  } | null;

  const channel = job.social_channels as unknown as {
    id: string;
    name: string;
    platform: SocialPlatform;
    channel_type: SocialChannelType;
    social_account_id: string | null;
    connection_status: string;
  } | null;

  const link = job.affiliate_links as unknown as { id: string; affiliate_url: string } | null;

  if (!product || !channel) {
    return { ok: false, error: "Produto ou canal vinculado não encontrado." };
  }

  // Busca regras de conformidade ativas do marketplace
  const { data: rulesData } = await admin
    .from("compliance_rules")
    .select("rule_code, title, severity, channel_platform, confirmed_by_owner, is_active")
    .eq("user_id", params.userId)
    .eq("marketplace_id", product.marketplace_id)
    .eq("is_active", true);

  const mediaUrls = Array.isArray(job.media_urls) ? (job.media_urls as string[]) : [];

  // Avalia trava de aprovação humana + integridade pós-edição + conformidade
  const compliance = evaluatePublicationCompliance({
    status: job.status as PublicationJobStatus,
    approvedBy: job.approved_by,
    approvedContentHash: job.approved_content_hash,
    caption: job.caption,
    mediaUrls,
    mediaType: (job.media_type ?? "image") as PublicationMediaType,
    socialChannelId: channel.id,
    channelPlatform: channel.platform,
    channelType: channel.channel_type,
    affiliateLinkId: job.affiliate_link_id,
    affiliateUrl: link?.affiliate_url ?? null,
    marketplaceSlug: product.marketplaces?.slug ?? "other",
    productPriceConfirmed: Boolean(product.price_confirmed),
    productPromoPrice: product.promo_price,
    productCouponCode: product.coupon_code,
    productImagePermissionConfirmed: Boolean(product.image_permission_confirmed),
    rules: (rulesData ?? []) as ComplianceRule[],
  });

  if (!compliance.canAutoPublish) {
    const firstMsg = compliance.blockingIssues[0]?.message ?? "Publicação bloqueada por conformidade.";
    await admin
      .from("publication_jobs")
      .update({
        compliance_verified: false,
        compliance_issues: compliance.blockingIssues,
        error_message: firstMsg,
      })
      .eq("id", job.id);

    await admin.from("publication_logs").insert({
      user_id: params.userId,
      publication_job_id: job.id,
      level: "warning",
      event_type: "publish_blocked_compliance",
      message: firstMsg,
      payload: { blocking_codes: compliance.blockingIssues.map((i) => i.code) },
    });

    return {
      ok: false,
      error: firstMsg,
      blockingIssues: compliance.blockingIssues.map((i) => ({
        code: i.code,
        message: i.message,
      })),
    };
  }

  // WhatsApp Status e Grupos são exclusivamente assistidos (nunca simular publicação automática!)
  if (
    channel.channel_type === "whatsapp_business_status" ||
    channel.channel_type === "whatsapp_business_group"
  ) {
    await admin.from("publication_logs").insert({
      user_id: params.userId,
      publication_job_id: job.id,
      level: "info",
      event_type: "whatsapp_assisted_required",
      message:
        "Canal WhatsApp Status/Grupos requer compartilhamento assistido na tela de WhatsApp Business.",
    });

    return {
      ok: false,
      requiresAssistedAction: true,
      error:
        "Status e Grupos do WhatsApp não possuem publicação automática na API oficial. Utilize a tela /canais/whatsapp para compartilhamento assistido e confirmação manual.",
    };
  }

  // WhatsApp Cloud API (módulo opcional exige destinatário + template aprovado na tela /canais/whatsapp)
  if (channel.channel_type === "whatsapp_official_api") {
    return {
      ok: false,
      requiresAssistedAction: true,
      error:
        "Envios via WhatsApp Cloud API exigem seleção de destinatário com opt-in confirmado e template aprovado pela Meta em /canais/whatsapp.",
    };
  }

  // Instagram Business (Meta Graph API oficial)
  const { data: socialAccount } = await admin
    .from("social_accounts")
    .select("id, external_account_id, connection_status, granted_scopes, missing_scopes, token_expires_at")
    .eq("user_id", params.userId)
    .eq("platform", "instagram")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!socialAccount || socialAccount.connection_status !== "connected") {
    const reason =
      socialAccount?.connection_status === "insufficient_permissions"
        ? `Permissões insuficientes na conta Instagram: faltam ${(socialAccount.missing_scopes ?? []).join(", ")}.`
        : "Conta Instagram Business não conectada. Conecte oficialmente via Meta OAuth em /canais/instagram.";

    await admin
      .from("publication_jobs")
      .update({ status: "failed", error_message: reason })
      .eq("id", job.id);

    await admin.from("publication_logs").insert({
      user_id: params.userId,
      publication_job_id: job.id,
      level: "error",
      event_type: "instagram_not_connected",
      message: reason,
    });

    return { ok: false, error: reason };
  }

  if (
    socialAccount.token_expires_at &&
    new Date(socialAccount.token_expires_at).getTime() <= Date.now()
  ) {
    const expiredMsg = "Token do Instagram Business expirado. Renove ou reconecte em /canais/instagram.";
    await admin
      .from("social_accounts")
      .update({ connection_status: "expired" })
      .eq("id", socialAccount.id);
    await admin
      .from("publication_jobs")
      .update({ status: "failed", error_message: expiredMsg })
      .eq("id", job.id);
    return { ok: false, error: expiredMsg };
  }

  const tokenRecord = await loadDecryptedIntegrationToken({
    userId: params.userId,
    socialAccountId: socialAccount.id,
    provider: "meta_instagram",
  });

  if (!tokenRecord) {
    const noTokenMsg = "Token criptografado não encontrado no cofre do backend. Reconecte o Instagram.";
    await admin
      .from("publication_jobs")
      .update({ status: "failed", error_message: noTokenMsg })
      .eq("id", job.id);
    return { ok: false, error: noTokenMsg };
  }

  // Gera URL assinada temporária caso a mídia esteja no bucket privado product-media
  let publicMediaUrl = mediaUrls[0] ?? "";
  if (publicMediaUrl && !publicMediaUrl.startsWith("https://")) {
    const { data: signed } = await admin.storage
      .from("product-media")
      .createSignedUrl(publicMediaUrl, 1800);
    publicMediaUrl = signed?.signedUrl ?? "";
  }

  const idempotencyKey =
    job.idempotency_key ??
    buildPublicationIdempotencyKey({
      publicationJobId: job.id,
      approvedContentHash: compliance.currentContentHash,
      channelId: channel.id,
    });

  await admin
    .from("publication_jobs")
    .update({
      status: "publishing",
      idempotency_key: idempotencyKey,
      compliance_verified: true,
      compliance_issues: compliance.warnings,
      error_message: null,
    })
    .eq("id", job.id);

  const effectiveMediaType: PublicationMediaType =
    channel.channel_type === "instagram_business_stories"
      ? job.media_type === "video" || job.media_type === "story_video"
        ? "story_video"
        : "story_image"
      : ((job.media_type ?? "image") as PublicationMediaType);

  const publishResult = await publishToInstagramGraphApi({
    accessToken: tokenRecord.accessToken,
    igUserId: socialAccount.external_account_id,
    mediaType: effectiveMediaType,
    mediaUrl: publicMediaUrl,
    caption: job.caption,
  });

  if (!publishResult.ok || !publishResult.externalPostId) {
    const errMsg = publishResult.error ?? "Falha desconhecida ao publicar no Instagram.";
    await admin
      .from("publication_jobs")
      .update({
        status: "failed",
        error_message: errMsg,
      })
      .eq("id", job.id);

    await admin.from("publication_logs").insert({
      user_id: params.userId,
      publication_job_id: job.id,
      level: "error",
      event_type: "instagram_publish_failed",
      message: errMsg,
      payload: { container_id: publishResult.containerId ?? null },
    });

    return { ok: false, error: errMsg };
  }

  await admin
    .from("publication_jobs")
    .update({
      status: "published",
      published_at: new Date().toISOString(),
      external_post_id: publishResult.externalPostId,
      error_message: null,
    })
    .eq("id", job.id);

  await admin.from("publication_logs").insert({
    user_id: params.userId,
    publication_job_id: job.id,
    level: "audit",
    event_type: "instagram_published",
    message: `Publicado com confirmação oficial no Instagram (ID ${publishResult.externalPostId}).`,
    payload: {
      external_post_id: publishResult.externalPostId,
      media_type: effectiveMediaType,
    },
  });

  return {
    ok: true,
    externalPostId: publishResult.externalPostId,
  };
}

/**
 * Worker de segundo plano para processar a fila persistente `scheduled_publications`.
 * Controla tentativas, backoff exponencial, locks, idempotência e registro detalhado de erros.
 */
export async function processDueScheduledPublications(filterUserId?: string): Promise<{
  ok: boolean;
  processed: number;
  succeeded: number;
  failed: number;
  error?: string;
}> {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return {
      ok: false,
      processed: 0,
      succeeded: 0,
      failed: 0,
      error: "SUPABASE_SERVICE_ROLE_KEY não configurada no backend.",
    };
  }

  const nowIso = new Date().toISOString();
  let query = admin
    .from("scheduled_publications")
    .select("*")
    .eq("status", "queued")
    .lte("scheduled_for", nowIso)
    .order("scheduled_for", { ascending: true })
    .limit(10);

  if (filterUserId) {
    query = query.eq("user_id", filterUserId);
  }

  const { data: dueRows, error } = await query;
  if (error) {
    logEvent("error", "scheduler_fetch_failed", "Erro ao consultar fila de agendamentos", {
      code: error.code,
    });
    return { ok: false, processed: 0, succeeded: 0, failed: 0, error: "Erro ao ler fila." };
  }

  let processed = 0;
  let succeeded = 0;
  let failed = 0;

  for (const row of dueRows ?? []) {
    if (row.next_retry_at && new Date(row.next_retry_at).getTime() > Date.now()) {
      continue;
    }

    // Lock otimista atômico: apenas 1 worker processa esta linha
    const { data: locked } = await admin
      .from("scheduled_publications")
      .update({
        status: "processing",
        locked_at: new Date().toISOString(),
        attempt_count: Number(row.attempt_count ?? 0) + 1,
      })
      .eq("id", row.id)
      .eq("status", "queued")
      .select("*")
      .maybeSingle();

    if (!locked) continue;
    processed += 1;

    const result = await executePublicationJobById({
      userId: locked.user_id,
      publicationJobId: locked.publication_job_id,
      useAdminClient: true,
    });

    if (result.ok) {
      succeeded += 1;
      await admin
        .from("scheduled_publications")
        .update({
          status: "completed",
          processed_at: new Date().toISOString(),
          external_reference_id: result.externalPostId ?? null,
          last_error: null,
        })
        .eq("id", locked.id);
    } else {
      failed += 1;
      const exhausted =
        locked.attempt_count >= locked.max_attempts || Boolean(result.requiresAssistedAction);

      await admin
        .from("scheduled_publications")
        .update({
          status: exhausted ? "failed" : "queued",
          next_retry_at: exhausted ? null : computeNextRetryIso(locked.attempt_count),
          last_error: result.error ?? "Erro no processamento agendado.",
          processed_at: exhausted ? new Date().toISOString() : null,
        })
        .eq("id", locked.id);
    }
  }

  return { ok: true, processed, succeeded, failed };
}
