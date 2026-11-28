"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recordAuditLog } from "@/lib/supabase/workspace";
import { logEvent } from "@/lib/logger";
import {
  affiliateAccountSchema,
  brandSettingsSchema,
  complianceRuleSchema,
  creativeAssetSaveSchema,
  productContentSaveSchema,
  productFormSchema,
  publicationJobCreateSchema,
  socialChannelUpdateSchema,
} from "@/lib/validations";
import { getMarketplaceAdapter } from "@/lib/marketplaces/adapters";
import {
  analyzeAffiliateLink,
  buildCanonicalKeyForProduct,
} from "@/lib/marketplaces/link-analyzer";
import { computePublicationContentHash } from "@/lib/security/crypto";
import { APP_TIMEZONE, parseSaoPauloDateTimeToIso } from "@/lib/scheduler/timezone";
import { buildPublicationIdempotencyKey } from "@/lib/scheduler/timezone.server";
import { calculateDiscountPercent } from "@/lib/utils";
import type {
  ContentGenerationSource,
  CreativeFormat,
  MarketplaceSlug,
  ProductDataSource,
  ProductStatus,
  PublicationTemplate,
  WhatsAppShareMode,
  WhatsAppShareState,
} from "@/types/database";

export interface ActionResult<T = undefined> {
  ok: boolean;
  message: string;
  data?: T;
  fieldErrors?: Record<string, string>;
}

async function getAuthenticatedActionContext() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { error: "Supabase não configurado no ambiente (.env.local)." as const };
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) {
    return { error: "Sessão expirada. Faça login novamente." as const };
  }
  return { supabase, user };
}

function formatZodErrors(
  issues: Array<{ path: Array<string | number>; message: string }>
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path[0] ? String(issue.path[0]) : "_form";
    if (!map[key]) map[key] = issue.message;
  }
  return map;
}

// ----------------------------------------------------------------------------
// 1. Produtos e Links de Afiliado
// ----------------------------------------------------------------------------
export async function createProductAction(input: {
  marketplace_id: string;
  affiliate_account_id?: string | null;
  title: string;
  description?: string;
  category?: string;
  external_product_id?: string;
  original_url: string;
  affiliate_url: string;
  image_url?: string | null;
  original_price?: string | number | null;
  promo_price?: string | number | null;
  price_confirmed?: boolean;
  image_permission_confirmed?: boolean;
  data_source?: ProductDataSource;
  coupon_code?: string;
  status?: ProductStatus;
  notes?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  create_publication_job?: boolean;
  social_channel_id?: string | null;
  publication_caption?: string;
  publication_status?: "draft" | "pending_approval";
}): Promise<
  ActionResult<{
    productId: string;
    affiliateLinkId?: string | null;
    duplicateProductId?: string;
  }>
> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = productFormSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Revise os campos destacados antes de salvar.",
      fieldErrors: formatZodErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const { supabase, user } = ctx;

  // Valida marketplace e domínio do adaptador oficial
  const { data: marketplace, error: mktErr } = await supabase
    .from("marketplaces")
    .select("id, slug, name, adapter_key")
    .eq("id", data.marketplace_id)
    .eq("user_id", user.id)
    .single();

  if (mktErr || !marketplace) {
    return { ok: false, message: "Marketplace não encontrado para sua conta." };
  }

  const adapter = getMarketplaceAdapter(marketplace.adapter_key);
  if (adapter) {
    const urlCheck = adapter.validateProductUrl(data.original_url);
    if (!urlCheck.valid) {
      return {
        ok: false,
        message: urlCheck.reason ?? "URL do produto não pertence ao marketplace selecionado.",
        fieldErrors: { original_url: urlCheck.reason ?? "URL incompatível com o marketplace." },
      };
    }
  }

  // Analisa link de afiliado para preservar 100% dos parâmetros e calcular chave canônica anti-duplicidade
  const analyzedAffiliate = analyzeAffiliateLink(data.affiliate_url);
  const resolvedExternalId =
    data.external_product_id || analyzedAffiliate.externalProductId || null;
  const canonicalKey = buildCanonicalKeyForProduct(
    marketplace.slug as MarketplaceSlug,
    resolvedExternalId,
    data.original_url
  );

  // Prevenção de duplicidade: verifica se o produto já existe para o usuário
  const { data: existingProduct } = await supabase
    .from("products")
    .select("id, title")
    .eq("user_id", user.id)
    .eq("canonical_key", canonicalKey)
    .maybeSingle();

  if (existingProduct) {
    return {
      ok: false,
      message: `Este produto já está cadastrado ("${existingProduct.title}"). Evitamos duplicidade — abra o produto no Estúdio de criação para gerar novas versões e formatos de divulgação.`,
      data: {
        productId: existingProduct.id,
        duplicateProductId: existingProduct.id,
      },
    };
  }

  const computedDiscount = data.price_confirmed
    ? calculateDiscountPercent(data.original_price, data.promo_price)
    : null;

  const { data: insertedProduct, error: prodError } = await supabase
    .from("products")
    .insert({
      user_id: user.id,
      marketplace_id: data.marketplace_id,
      title: data.title,
      description: data.description || null,
      category: data.category || null,
      external_product_id: resolvedExternalId,
      canonical_key: canonicalKey,
      original_url: data.original_url,
      image_url: input.image_url || null,
      original_price: data.original_price,
      promo_price: data.promo_price,
      discount_percent: computedDiscount,
      price_confirmed: data.price_confirmed,
      image_permission_confirmed: data.image_permission_confirmed,
      data_source: data.data_source,
      last_synced_at: new Date().toISOString(),
      currency: "BRL",
      coupon_code: data.coupon_code || null,
      status: data.status,
      notes: data.notes || null,
    })
    .select("id")
    .single();

  if (prodError || !insertedProduct) {
    if (prodError?.code === "23505") {
      return {
        ok: false,
        message: "Produto duplicado detectado pelo banco de dados. Utilize o produto já cadastrado.",
      };
    }
    logEvent("error", "product_create_failed", "Erro ao inserir produto", {
      code: prodError?.code,
    });
    return { ok: false, message: "Não foi possível cadastrar o achadinho. Tente novamente." };
  }

  // Preserva integralmente a URL de afiliado colada e todos os parâmetros
  const { data: insertedLink, error: linkError } = await supabase
    .from("affiliate_links")
    .insert({
      user_id: user.id,
      product_id: insertedProduct.id,
      marketplace_id: data.marketplace_id,
      affiliate_account_id: data.affiliate_account_id,
      affiliate_url: data.affiliate_url,
      raw_affiliate_url: data.affiliate_url,
      preserved_params: analyzedAffiliate.preservedParams,
      utm_source: data.utm_source || analyzedAffiliate.preservedParams.utm_source || null,
      utm_medium: data.utm_medium || analyzedAffiliate.preservedParams.utm_medium || null,
      utm_campaign: data.utm_campaign || analyzedAffiliate.preservedParams.utm_campaign || null,
      is_active: true,
    })
    .select("id")
    .single();

  if (linkError) {
    logEvent("error", "affiliate_link_create_failed", "Erro ao salvar link de afiliado", {
      code: linkError.code,
    });
    return {
      ok: false,
      message: "Produto salvo, mas houve erro ao registrar o link de afiliado.",
    };
  }

  let createdJobId: string | null = null;
  if (data.create_publication_job && data.social_channel_id) {
    const { data: jobData, error: jobError } = await supabase
      .from("publication_jobs")
      .insert({
        user_id: user.id,
        product_id: insertedProduct.id,
        affiliate_link_id: insertedLink?.id ?? null,
        social_channel_id: data.social_channel_id,
        status: data.publication_status,
        caption: data.publication_caption || data.title,
        media_urls: input.image_url ? [input.image_url] : [],
      })
      .select("id")
      .single();

    if (!jobError && jobData) {
      createdJobId = jobData.id;
    }
  }

  await recordAuditLog({
    userId: user.id,
    level: "audit",
    eventType: "product_created",
    message: `Achadinho "${data.title}" cadastrado (${marketplace.name}) — fonte: ${data.data_source}.`,
    publicationJobId: createdJobId,
    payload: {
      product_id: insertedProduct.id,
      marketplace_id: data.marketplace_id,
      canonical_key: canonicalKey,
      preserved_params_count: Object.keys(analyzedAffiliate.preservedParams).length,
    },
  });

  revalidatePath("/");
  revalidatePath("/produtos");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/radar");
  revalidatePath("/relatorios");
  revalidatePath("/estudio");

  return {
    ok: true,
    message: createdJobId
      ? "Achadinho cadastrado e enviado para a Central de Aprovação."
      : "Achadinho cadastrado com sucesso.",
    data: {
      productId: insertedProduct.id,
      affiliateLinkId: insertedLink?.id ?? null,
    },
  };
}

export async function updateProductStatusAction(
  productId: string,
  status: ProductStatus
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("products")
    .update({ status })
    .eq("id", productId)
    .eq("user_id", ctx.user.id);

  if (error) {
    logEvent("error", "product_status_update_failed", "Erro ao atualizar status do produto", {
      code: error.code,
    });
    return { ok: false, message: "Não foi possível atualizar o status do produto." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "product_status_updated",
    message: `Status do produto atualizado para "${status}".`,
    payload: { product_id: productId, status },
  });

  revalidatePath("/");
  revalidatePath("/produtos");
  return { ok: true, message: "Status atualizado." };
}

export async function deleteProductAction(productId: string): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("products")
    .delete()
    .eq("id", productId)
    .eq("user_id", ctx.user.id);

  if (error) {
    logEvent("error", "product_delete_failed", "Erro ao remover produto", { code: error.code });
    return { ok: false, message: "Não foi possível excluir o produto." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "product_deleted",
    message: "Produto removido pelo proprietário.",
    payload: { product_id: productId },
  });

  revalidatePath("/");
  revalidatePath("/produtos");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/radar");
  revalidatePath("/relatorios");
  revalidatePath("/calendario");
  return { ok: true, message: "Produto excluído." };
}

// ----------------------------------------------------------------------------
// 2. Marketplaces e Regras de Conformidade
// ----------------------------------------------------------------------------
export async function toggleMarketplaceActiveAction(
  marketplaceId: string,
  isActive: boolean
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("marketplaces")
    .update({ is_active: isActive })
    .eq("id", marketplaceId)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Erro ao atualizar status do marketplace." };
  }

  revalidatePath("/marketplaces");
  revalidatePath("/produtos/novo");
  return { ok: true, message: isActive ? "Marketplace ativado." : "Marketplace desativado." };
}

export async function createComplianceRuleAction(input: {
  marketplace_id: string;
  rule_code: string;
  title: string;
  description: string;
  severity: "info" | "warning" | "blocking";
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = complianceRuleSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Corrija os campos da regra de conformidade.",
      fieldErrors: formatZodErrors(parsed.error.issues),
    };
  }

  const { error } = await ctx.supabase.from("compliance_rules").insert({
    user_id: ctx.user.id,
    ...parsed.data,
    is_active: true,
  });

  if (error) {
    if (error.code === "23505") {
      return { ok: false, message: "Já existe uma regra com este código neste marketplace." };
    }
    return { ok: false, message: "Não foi possível salvar a regra de conformidade." };
  }

  revalidatePath("/marketplaces");
  return { ok: true, message: "Regra de conformidade adicionada." };
}

export async function toggleComplianceRuleAction(
  ruleId: string,
  isActive: boolean
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("compliance_rules")
    .update({ is_active: isActive })
    .eq("id", ruleId)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Erro ao atualizar regra." };
  }

  revalidatePath("/marketplaces");
  return { ok: true, message: "Regra atualizada." };
}

// ----------------------------------------------------------------------------
// 3. Contas de Afiliados
// ----------------------------------------------------------------------------
export async function createAffiliateAccountAction(input: {
  marketplace_id: string;
  account_label: string;
  affiliate_tag: string;
  tracking_id?: string;
  status: "active" | "inactive" | "pending_verification";
  is_default: boolean;
  credential_env_ref?: string;
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = affiliateAccountSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Revise os dados da conta de afiliado.",
      fieldErrors: formatZodErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  if (data.is_default) {
    await ctx.supabase
      .from("affiliate_accounts")
      .update({ is_default: false })
      .eq("user_id", ctx.user.id)
      .eq("marketplace_id", data.marketplace_id);
  }

  const { error } = await ctx.supabase.from("affiliate_accounts").insert({
    user_id: ctx.user.id,
    marketplace_id: data.marketplace_id,
    account_label: data.account_label,
    affiliate_tag: data.affiliate_tag,
    tracking_id: data.tracking_id || null,
    status: data.status,
    is_default: data.is_default,
    credential_env_ref: data.credential_env_ref || null,
  });

  if (error) {
    logEvent("error", "affiliate_account_create_failed", "Erro ao criar conta de afiliado", {
      code: error.code,
    });
    return { ok: false, message: "Não foi possível salvar a conta de afiliado." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "affiliate_account_created",
    message: `Conta de afiliado "${data.account_label}" cadastrada.`,
    payload: { marketplace_id: data.marketplace_id },
  });

  revalidatePath("/contas-afiliados");
  revalidatePath("/produtos/novo");
  return { ok: true, message: "Conta de afiliado cadastrada com sucesso." };
}

export async function deleteAffiliateAccountAction(accountId: string): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("affiliate_accounts")
    .delete()
    .eq("id", accountId)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Não foi possível remover a conta de afiliado." };
  }

  revalidatePath("/contas-afiliados");
  revalidatePath("/produtos/novo");
  return { ok: true, message: "Conta removida." };
}

// ----------------------------------------------------------------------------
// 4. Canais de Publicação (Instagram / WhatsApp — sem simulação)
// ----------------------------------------------------------------------------
export async function updateSocialChannelAction(input: {
  id: string;
  name: string;
  handle_or_identifier?: string;
  is_active: boolean;
  notes?: string;
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = socialChannelUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Revise os dados do canal.",
      fieldErrors: formatZodErrors(parsed.error.issues),
    };
  }

  const { data: existing } = await ctx.supabase
    .from("social_channels")
    .select("settings")
    .eq("id", parsed.data.id)
    .eq("user_id", ctx.user.id)
    .single();

  const mergedSettings = {
    ...((existing?.settings as Record<string, unknown> | null) ?? {}),
    notes: parsed.data.notes || "",
  };

  const { error } = await ctx.supabase
    .from("social_channels")
    .update({
      name: parsed.data.name,
      handle_or_identifier: parsed.data.handle_or_identifier || null,
      is_active: parsed.data.is_active,
      settings: mergedSettings,
    })
    .eq("id", parsed.data.id)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Erro ao atualizar configurações do canal." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "channel_updated",
    message: `Configurações do canal "${parsed.data.name}" atualizadas.`,
    payload: { social_channel_id: parsed.data.id },
  });

  revalidatePath("/canais");
  revalidatePath("/produtos/novo");
  revalidatePath("/aprovacao");
  return { ok: true, message: "Canal atualizado com sucesso." };
}

// ----------------------------------------------------------------------------
// 5. Central de Aprovação e Calendário (publication_jobs + publication_logs)
// ----------------------------------------------------------------------------
export async function createPublicationJobAction(input: {
  product_id: string;
  affiliate_link_id?: string | null;
  social_channel_id: string;
  caption: string;
  template_name?: string;
  status: "draft" | "pending_approval";
  scheduled_for?: string;
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = publicationJobCreateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Revise os dados da publicação.",
      fieldErrors: formatZodErrors(parsed.error.issues),
    };
  }

  const scheduledIso = parsed.data.scheduled_for
    ? new Date(parsed.data.scheduled_for).toISOString()
    : null;

  const { data: created, error } = await ctx.supabase
    .from("publication_jobs")
    .insert({
      user_id: ctx.user.id,
      product_id: parsed.data.product_id,
      affiliate_link_id: parsed.data.affiliate_link_id ?? null,
      social_channel_id: parsed.data.social_channel_id,
      caption: parsed.data.caption,
      template_name: parsed.data.template_name || null,
      status: parsed.data.status,
      scheduled_for: scheduledIso,
    })
    .select("id")
    .single();

  if (error || !created) {
    return { ok: false, message: "Não foi possível criar a publicação." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "publication_job_created",
    message: `Publicação criada com status "${parsed.data.status}".`,
    publicationJobId: created.id,
  });

  revalidatePath("/");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/calendario");
  revalidatePath("/relatorios");
  return { ok: true, message: "Publicação registrada na fila." };
}

export async function reviewPublicationJobAction(input: {
  jobId: string;
  decision: "approved" | "rejected" | "draft" | "saved_for_future";
  rejectionReason?: string;
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { data: job, error: fetchErr } = await ctx.supabase
    .from("publication_jobs")
    .select("id, caption, media_urls, social_channel_id, affiliate_link_id, media_type, status")
    .eq("id", input.jobId)
    .eq("user_id", ctx.user.id)
    .single();

  if (fetchErr || !job) {
    return { ok: false, message: "Publicação não encontrada." };
  }

  const contentHash = computePublicationContentHash({
    caption: job.caption,
    mediaUrls: Array.isArray(job.media_urls) ? (job.media_urls as string[]) : [],
    socialChannelId: job.social_channel_id,
    affiliateLinkId: job.affiliate_link_id,
    mediaType: job.media_type ?? "image",
  });

  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    status: input.decision,
    content_hash: contentHash,
  };

  if (input.decision === "approved") {
    updates.approved_by = ctx.user.id;
    updates.approved_at = nowIso;
    updates.approved_content_hash = contentHash;
    updates.rejection_reason = null;
  } else if (input.decision === "rejected") {
    updates.approved_by = null;
    updates.approved_at = null;
    updates.approved_content_hash = null;
    updates.rejection_reason = input.rejectionReason?.trim() || "Rejeitada na revisão.";
  } else {
    updates.approved_by = null;
    updates.approved_at = null;
    updates.approved_content_hash = null;
    updates.rejection_reason = null;
  }

  const { error } = await ctx.supabase
    .from("publication_jobs")
    .update(updates)
    .eq("id", input.jobId)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Não foi possível atualizar a revisão da publicação." };
  }

  if (input.decision === "approved" || input.decision === "rejected") {
    await ctx.supabase.from("approvals").insert({
      user_id: ctx.user.id,
      publication_job_id: input.jobId,
      approved_by: ctx.user.id,
      decision: input.decision,
      content_hash: contentHash,
      notes: input.rejectionReason?.trim() || null,
      approved_at: nowIso,
    });
  }

  const decisionMsg =
    input.decision === "approved"
      ? `Oferta aprovada explicitamente em ${nowIso} (hash ${contentHash.slice(0, 10)}). Pronta para publicar ou agendar.`
      : input.decision === "rejected"
        ? `Oferta rejeitada: ${input.rejectionReason?.trim() || "sem observação"}.`
        : input.decision === "saved_for_future"
          ? "Oferta salva para publicação futura."
          : "Oferta devolvida para rascunho.";

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: `publication_${input.decision}`,
    message: decisionMsg,
    publicationJobId: input.jobId,
  });

  revalidatePath("/");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/calendario");
  revalidatePath("/canais/whatsapp");
  revalidatePath("/relatorios");
  return { ok: true, message: "Decisão registrada com sucesso." };
}

export async function updatePublicationJobCaptionAction(
  jobId: string,
  caption: string
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const cleaned = caption.trim();
  if (cleaned.length < 5) {
    return { ok: false, message: "A legenda deve ter pelo menos 5 caracteres." };
  }

  const { data: before } = await ctx.supabase
    .from("publication_jobs")
    .select("id, status, media_urls, social_channel_id, affiliate_link_id, media_type")
    .eq("id", jobId)
    .eq("user_id", ctx.user.id)
    .single();

  if (!before) {
    return { ok: false, message: "Publicação não encontrada." };
  }

  const wasApprovedOrScheduled = before.status === "approved" || before.status === "scheduled";
  const newHash = computePublicationContentHash({
    caption: cleaned,
    mediaUrls: Array.isArray(before.media_urls) ? (before.media_urls as string[]) : [],
    socialChannelId: before.social_channel_id,
    affiliateLinkId: before.affiliate_link_id,
    mediaType: before.media_type ?? "image",
  });

  const { error } = await ctx.supabase
    .from("publication_jobs")
    .update({
      caption: cleaned,
      content_hash: newHash,
    })
    .eq("id", jobId)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Não foi possível salvar a edição da legenda." };
  }

  if (wasApprovedOrScheduled) {
    await ctx.supabase.from("approvals").insert({
      user_id: ctx.user.id,
      publication_job_id: jobId,
      approved_by: ctx.user.id,
      decision: "invalidated",
      content_hash: newHash,
      invalidated_at: new Date().toISOString(),
      invalidation_reason: "Conteúdo editado após aprovação anterior; nova aprovação obrigatória.",
    });
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: wasApprovedOrScheduled
      ? "approval_invalidated_by_edit"
      : "publication_caption_edited",
    message: wasApprovedOrScheduled
      ? "Legenda editada após aprovação: aprovação anterior invalidada automaticamente (nova aprovação exigida)."
      : "Legenda editada manualmente na Central de Aprovação.",
    publicationJobId: jobId,
  });

  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/calendario");
  return {
    ok: true,
    message: wasApprovedOrScheduled
      ? "Edição salva! Como o conteúdo mudou após a aprovação, a aprovação anterior foi invalidada e uma nova aprovação é obrigatória."
      : "Edição salva com sucesso.",
  };
}

export async function cancelScheduledPublicationAction(jobId: string): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { data: job } = await ctx.supabase
    .from("publication_jobs")
    .select("id, status")
    .eq("id", jobId)
    .eq("user_id", ctx.user.id)
    .single();

  if (!job) return { ok: false, message: "Publicação não encontrada." };
  if (job.status === "published") {
    return { ok: false, message: "Não é possível cancelar uma publicação já concluída." };
  }

  await ctx.supabase
    .from("scheduled_publications")
    .update({
      status: "cancelled",
      last_error: "Cancelado manualmente pelo proprietário antes da publicação.",
    })
    .eq("publication_job_id", jobId)
    .eq("user_id", ctx.user.id)
    .in("status", ["queued", "failed"]);

  await ctx.supabase
    .from("publication_jobs")
    .update({ status: "cancelled" })
    .eq("id", jobId)
    .eq("user_id", ctx.user.id);

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "publication_cancelled",
    message: "Agendamento/publicação cancelado manualmente antes do envio.",
    publicationJobId: jobId,
  });

  revalidatePath("/");
  revalidatePath("/publicacoes");
  revalidatePath("/calendario");
  revalidatePath("/aprovacao");
  return { ok: true, message: "Publicação cancelada com sucesso." };
}

export async function retryFailedPublicationAction(jobId: string): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { data: job } = await ctx.supabase
    .from("publication_jobs")
    .select("id, status, approved_by, approved_content_hash, social_channel_id")
    .eq("id", jobId)
    .eq("user_id", ctx.user.id)
    .single();

  if (!job) return { ok: false, message: "Publicação não encontrada." };
  if (!job.approved_by || !job.approved_content_hash) {
    return {
      ok: false,
      message: "Esta publicação precisa de aprovação humana válida antes de ser reprocessada.",
    };
  }

  const nowIso = new Date().toISOString();
  const retryKey = buildPublicationIdempotencyKey({
    publicationJobId: job.id,
    approvedContentHash: job.approved_content_hash,
    channelId: job.social_channel_id,
    scheduledForIso: `retry-${Date.now()}`,
  });

  await ctx.supabase.from("scheduled_publications").insert({
    user_id: ctx.user.id,
    publication_job_id: job.id,
    social_channel_id: job.social_channel_id,
    idempotency_key: retryKey,
    timezone: APP_TIMEZONE,
    scheduled_for: nowIso,
    status: "queued",
    attempt_count: 0,
    max_attempts: 3,
  });

  await ctx.supabase
    .from("publication_jobs")
    .update({ status: "scheduled", scheduled_for: nowIso, error_message: null })
    .eq("id", job.id)
    .eq("user_id", ctx.user.id);

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "publication_manual_retry_queued",
    message: "Publicação com erro reenviada manualmente para a fila de processamento.",
    publicationJobId: job.id,
  });

  revalidatePath("/publicacoes");
  revalidatePath("/calendario");
  return { ok: true, message: "Reprocessamento enfileirado na fila persistente." };
}

export async function recordWhatsAppAssistedShareAction(input: {
  jobId: string;
  mode: WhatsAppShareMode;
  state: WhatsAppShareState;
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { data: job } = await ctx.supabase
    .from("publication_jobs")
    .select("id, status, approved_by, approved_content_hash")
    .eq("id", input.jobId)
    .eq("user_id", ctx.user.id)
    .single();

  if (!job) return { ok: false, message: "Publicação não encontrada." };
  if (!job.approved_by || !job.approved_content_hash) {
    return {
      ok: false,
      message: "Aprove esta oferta na Central de Aprovação antes de confirmar o compartilhamento.",
    };
  }

  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    whatsapp_share_mode: input.mode,
    whatsapp_share_state: input.state,
  };

  if (input.state === "shared_confirmed") {
    updates.whatsapp_shared_at = nowIso;
    updates.status = "published";
    updates.published_at = nowIso;
    updates.external_post_id = `whatsapp_assisted_${input.mode}_${Date.now()}`;
  }

  const { error } = await ctx.supabase
    .from("publication_jobs")
    .update(updates)
    .eq("id", input.jobId)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Não foi possível registrar o status do compartilhamento." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: `whatsapp_assisted_${input.state}`,
    message:
      input.state === "shared_confirmed"
        ? `Compartilhamento assistido no WhatsApp Business (${input.mode}) confirmado pelo proprietário.`
        : `Fluxo de compartilhamento assistido no WhatsApp Business (${input.mode}) iniciado.`,
    publicationJobId: input.jobId,
    payload: { mode: input.mode, state: input.state },
  });

  revalidatePath("/");
  revalidatePath("/canais/whatsapp");
  revalidatePath("/publicacoes");
  revalidatePath("/relatorios");

  return {
    ok: true,
    message:
      input.state === "shared_confirmed"
        ? "Compartilhamento confirmado e registrado no histórico!"
        : "Ação de compartilhamento registrada. Confirme após finalizar no WhatsApp Business.",
  };
}

export async function toggleComplianceRuleConfirmedAction(
  ruleId: string,
  confirmed: boolean
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const { error } = await ctx.supabase
    .from("compliance_rules")
    .update({ confirmed_by_owner: confirmed })
    .eq("id", ruleId)
    .eq("user_id", ctx.user.id);

  if (error) return { ok: false, message: "Erro ao atualizar confirmação da regra." };
  revalidatePath("/marketplaces");
  return {
    ok: true,
    message: confirmed
      ? "Regra confirmada pelo proprietário."
      : "Regra marcada como pendente de revisão (bloqueia publicação automática).",
  };
}

// ----------------------------------------------------------------------------
// 5B. Fase 2 — Conteúdos Versionados (IA + Manual) e Artes do Estúdio
// ----------------------------------------------------------------------------
export async function saveProductContentAction(input: {
  product_id: string;
  affiliate_link_id?: string | null;
  content_id?: string | null;
  status?: "draft" | "pending_approval" | "approved" | "rejected" | "saved_for_future";
  generation_source?: ContentGenerationSource;
  ai_model?: string | null;
  commercial_title: string;
  short_description: string;
  instagram_persuasive_text: string;
  instagram_caption: string;
  instagram_stories_text: string;
  whatsapp_status_text: string;
  whatsapp_group_message: string;
  hashtags: string;
  call_to_action: string;
  social_channel_id?: string | null;
  send_to_approval?: boolean;
}): Promise<ActionResult<{ contentId: string; versionNumber: number }>> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = productContentSaveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Dados de conteúdo inválidos.",
      fieldErrors: formatZodErrors(parsed.error.issues),
    };
  }

  const data = parsed.data;
  const { supabase, user } = ctx;

  // Todo conteúdo novo entra inicialmente como rascunho ou encaminhado para aprovação (nunca publicado automaticamente)
  const targetStatus = data.send_to_approval ? "pending_approval" : data.status;

  let contentId = data.content_id ?? null;
  let versionNumber = 1;

  if (contentId) {
    const { data: updated, error } = await supabase
      .from("product_contents")
      .update({
        status: targetStatus,
        generation_source: data.generation_source,
        ai_model: data.ai_model ?? null,
        commercial_title: data.commercial_title,
        short_description: data.short_description,
        instagram_persuasive_text: data.instagram_persuasive_text,
        instagram_caption: data.instagram_caption,
        instagram_stories_text: data.instagram_stories_text,
        whatsapp_status_text: data.whatsapp_status_text,
        whatsapp_group_message: data.whatsapp_group_message,
        hashtags: data.hashtags,
        call_to_action: data.call_to_action,
      })
      .eq("id", contentId)
      .eq("user_id", user.id)
      .select("id, version_number")
      .single();

    if (error || !updated) {
      return { ok: false, message: "Não foi possível atualizar esta versão de conteúdo." };
    }
    versionNumber = updated.version_number;
  } else {
    const { data: latest } = await supabase
      .from("product_contents")
      .select("version_number")
      .eq("user_id", user.id)
      .eq("product_id", data.product_id)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    versionNumber = (latest?.version_number ?? 0) + 1;

    const { data: inserted, error } = await supabase
      .from("product_contents")
      .insert({
        user_id: user.id,
        product_id: data.product_id,
        affiliate_link_id: data.affiliate_link_id ?? null,
        version_number: versionNumber,
        status: targetStatus,
        generation_source: data.generation_source,
        ai_model: data.ai_model ?? null,
        commercial_title: data.commercial_title,
        short_description: data.short_description,
        instagram_persuasive_text: data.instagram_persuasive_text,
        instagram_caption: data.instagram_caption,
        instagram_stories_text: data.instagram_stories_text,
        whatsapp_status_text: data.whatsapp_status_text,
        whatsapp_group_message: data.whatsapp_group_message,
        hashtags: data.hashtags,
        call_to_action: data.call_to_action,
        disclosure_included: true,
      })
      .select("id")
      .single();

    if (error || !inserted) {
      logEvent("error", "product_content_save_failed", "Erro ao salvar versão de conteúdo", {
        code: error?.code,
      });
      return { ok: false, message: "Não foi possível salvar a versão de conteúdo no banco." };
    }
    contentId = inserted.id;
  }

  let createdJobId: string | null = null;
  if (data.send_to_approval && data.social_channel_id) {
    const { data: channel } = await supabase
      .from("social_channels")
      .select("channel_type")
      .eq("id", data.social_channel_id)
      .eq("user_id", user.id)
      .maybeSingle();

    const captionForChannel =
      channel?.channel_type === "instagram_business_stories"
        ? data.instagram_stories_text || data.instagram_caption
        : channel?.channel_type === "whatsapp_business_status"
          ? data.whatsapp_status_text || data.whatsapp_group_message
          : channel?.channel_type === "whatsapp_business_group" ||
              channel?.channel_type === "whatsapp_official_api"
            ? data.whatsapp_group_message || data.whatsapp_status_text
            : [data.instagram_caption || data.instagram_persuasive_text, data.hashtags]
                .filter(Boolean)
                .join("\n\n");

    const { data: job } = await supabase
      .from("publication_jobs")
      .insert({
        user_id: user.id,
        product_id: data.product_id,
        affiliate_link_id: data.affiliate_link_id ?? null,
        social_channel_id: data.social_channel_id,
        product_content_id: contentId,
        status: "pending_approval",
        caption: captionForChannel || data.commercial_title,
        template_name: `Conteúdo v${versionNumber} (${data.generation_source})`,
      })
      .select("id")
      .single();

    createdJobId = job?.id ?? null;
  }

  await recordAuditLog({
    userId: user.id,
    level: "audit",
    eventType: data.send_to_approval ? "content_sent_to_approval" : "content_draft_saved",
    message: data.send_to_approval
      ? `Conteúdo v${versionNumber} salvo e enviado para a Central de Aprovação.`
      : `Conteúdo v${versionNumber} salvo como rascunho.`,
    publicationJobId: createdJobId,
    payload: { product_id: data.product_id, product_content_id: contentId },
  });

  revalidatePath("/");
  revalidatePath("/estudio");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/relatorios");

  if (!contentId) {
    return { ok: false, message: "Não foi possível salvar o conteúdo." };
  }

  return {
    ok: true,
    message: data.send_to_approval
      ? `Versão v${versionNumber} salva e encaminhada para Aprovações!`
      : `Versão v${versionNumber} salva como rascunho no banco.`,
    data: { contentId, versionNumber },
  };
}

export async function saveCreativeAssetAction(input: {
  product_id: string;
  product_content_id?: string | null;
  format: CreativeFormat;
  headline: string;
  subheadline?: string;
  show_price: boolean;
  show_discount: boolean;
  show_coupon: boolean;
  use_product_image: boolean;
  disclosure_badge?: string;
  design_config?: Record<string, unknown>;
  exported_image_path?: string | null;
  status?: "draft" | "pending_approval" | "saved_for_future";
  social_channel_id?: string | null;
  caption?: string;
}): Promise<ActionResult<{ assetId: string }>> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = creativeAssetSaveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Revise as configurações da arte.",
    };
  }

  const data = parsed.data;
  const { supabase, user } = ctx;

  // Conformidade server-side: só permite exibir preço/desconto se confirmados e cupom se existir
  const { data: product } = await supabase
    .from("products")
    .select("id, title, price_confirmed, promo_price, discount_percent, coupon_code, image_url, image_permission_confirmed")
    .eq("id", data.product_id)
    .eq("user_id", user.id)
    .single();

  if (!product) {
    return { ok: false, message: "Produto não encontrado." };
  }

  const safeShowPrice = Boolean(data.show_price && product.price_confirmed && product.promo_price !== null);
  const safeShowDiscount = Boolean(
    data.show_discount && product.price_confirmed && product.discount_percent !== null
  );
  const safeShowCoupon = Boolean(data.show_coupon && product.coupon_code);
  const safeUseImage = Boolean(
    data.use_product_image && product.image_url && product.image_permission_confirmed
  );

  const { data: asset, error } = await supabase
    .from("creative_assets")
    .insert({
      user_id: user.id,
      product_id: data.product_id,
      product_content_id: data.product_content_id ?? null,
      format: data.format,
      headline: data.headline,
      subheadline: data.subheadline || null,
      show_price: safeShowPrice,
      show_discount: safeShowDiscount,
      show_coupon: safeShowCoupon,
      use_product_image: safeUseImage,
      disclosure_badge: data.disclosure_badge,
      design_config: data.design_config,
      exported_image_path: data.exported_image_path ?? null,
      status: data.status,
    })
    .select("id")
    .single();

  if (error || !asset) {
    logEvent("error", "creative_asset_save_failed", "Erro ao salvar arte", {
      code: error?.code,
    });
    return { ok: false, message: "Não foi possível salvar a arte no Supabase." };
  }

  let jobId: string | null = null;
  if (data.status === "pending_approval" && data.social_channel_id) {
    const { data: linkRow } = await supabase
      .from("affiliate_links")
      .select("id")
      .eq("user_id", user.id)
      .eq("product_id", data.product_id)
      .limit(1)
      .maybeSingle();

    const { data: job } = await supabase
      .from("publication_jobs")
      .insert({
        user_id: user.id,
        product_id: data.product_id,
        affiliate_link_id: linkRow?.id ?? null,
        social_channel_id: data.social_channel_id,
        product_content_id: data.product_content_id ?? null,
        creative_asset_id: asset.id,
        status: "pending_approval",
        caption: data.caption || `${data.headline}\n\n${data.disclosure_badge}`,
        template_name: `Arte ${data.format.toUpperCase()}`,
        media_urls: data.exported_image_path ? [data.exported_image_path] : [],
      })
      .select("id")
      .single();
    jobId = job?.id ?? null;
  }

  await recordAuditLog({
    userId: user.id,
    level: "audit",
    eventType: "creative_asset_saved",
    message: `Arte (${data.format.toUpperCase()}) salva com status "${data.status}" para "${product.title}".`,
    publicationJobId: jobId,
    payload: { creative_asset_id: asset.id, format: data.format },
  });

  revalidatePath("/");
  revalidatePath("/estudio");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  return {
    ok: true,
    message:
      data.status === "pending_approval"
        ? "Arte salva e encaminhada para Aprovações!"
        : "Arte salva como rascunho no Estúdio.",
    data: { assetId: asset.id },
  };
}

export async function schedulePublicationJobAction(
  jobId: string,
  scheduledForLocal: string
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const scheduledIso = parseSaoPauloDateTimeToIso(scheduledForLocal);
  if (!scheduledIso) {
    return {
      ok: false,
      message: "Informe uma data e hora válidas (fuso America/Sao_Paulo) para agendamento.",
    };
  }

  const { data: job } = await ctx.supabase
    .from("publication_jobs")
    .select("id, status, approved_by, approved_content_hash, social_channel_id")
    .eq("id", jobId)
    .eq("user_id", ctx.user.id)
    .single();

  if (!job) {
    return { ok: false, message: "Publicação não encontrada." };
  }

  if (!job.approved_by || !job.approved_content_hash) {
    return {
      ok: false,
      message:
        "Agendamento bloqueado: aprove explicitamente a publicação na Central de Aprovação antes de agendar.",
    };
  }

  const idempotencyKey = buildPublicationIdempotencyKey({
    publicationJobId: job.id,
    approvedContentHash: job.approved_content_hash,
    channelId: job.social_channel_id,
    scheduledForIso: scheduledIso,
  });

  // Cancela agendamentos antigos ainda na fila para o mesmo job antes de inserir o novo
  await ctx.supabase
    .from("scheduled_publications")
    .update({ status: "cancelled" })
    .eq("publication_job_id", job.id)
    .eq("user_id", ctx.user.id)
    .eq("status", "queued");

  const { error: queueErr } = await ctx.supabase.from("scheduled_publications").insert({
    user_id: ctx.user.id,
    publication_job_id: job.id,
    social_channel_id: job.social_channel_id,
    idempotency_key: idempotencyKey,
    timezone: APP_TIMEZONE,
    scheduled_for: scheduledIso,
    status: "queued",
    attempt_count: 0,
    max_attempts: 3,
  });

  if (queueErr) {
    if (queueErr.code === "23505") {
      return {
        ok: false,
        message: "Já existe um agendamento idêntico registrado para este horário (idempotência).",
      };
    }
    return { ok: false, message: "Não foi possível gravar o agendamento na fila persistente." };
  }

  const { error } = await ctx.supabase
    .from("publication_jobs")
    .update({
      scheduled_for: scheduledIso,
      status: "scheduled",
      idempotency_key: idempotencyKey,
    })
    .eq("id", jobId)
    .eq("user_id", ctx.user.id);

  if (error) {
    return { ok: false, message: "Não foi possível agendar a publicação." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "publication_scheduled",
    message: `Publicação agendada (${APP_TIMEZONE}) para ${scheduledIso}.`,
    publicationJobId: jobId,
    payload: { idempotency_key: idempotencyKey, timezone: APP_TIMEZONE },
  });

  revalidatePath("/");
  revalidatePath("/calendario");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  return { ok: true, message: "Publicação agendada na fila (America/Sao_Paulo)." };
}

// ----------------------------------------------------------------------------
// 6. Configurações de Identidade Visual (profiles)
// ----------------------------------------------------------------------------
export async function updateBrandSettingsAction(input: {
  full_name?: string;
  profile_name: string;
  instagram_handle?: string;
  logo_url?: string | null;
  avatar_url?: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  typography_font:
    | "inter"
    | "plus-jakarta-sans"
    | "dm-sans"
    | "poppins"
    | "montserrat"
    | "merriweather";
  publication_templates: PublicationTemplate[];
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error ?? "Sessão expirada. Faça login novamente." };

  const parsed = brandSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: "Revise os campos da identidade visual.",
      fieldErrors: formatZodErrors(parsed.error.issues),
    };
  }

  const updatePayload: Record<string, unknown> = {
    full_name: parsed.data.full_name || null,
    profile_name: parsed.data.profile_name,
    instagram_handle: parsed.data.instagram_handle
      ? parsed.data.instagram_handle.replace(/^@/, "")
      : null,
    primary_color: parsed.data.primary_color,
    secondary_color: parsed.data.secondary_color,
    accent_color: parsed.data.accent_color,
    typography_font: parsed.data.typography_font,
    publication_templates: parsed.data.publication_templates,
  };

  if (input.logo_url !== undefined) {
    updatePayload.logo_url = input.logo_url;
  }
  if (input.avatar_url !== undefined) {
    updatePayload.avatar_url = input.avatar_url;
  }

  const { error } = await ctx.supabase
    .from("profiles")
    .update(updatePayload)
    .eq("id", ctx.user.id);

  if (error) {
    logEvent("error", "brand_settings_update_failed", "Erro ao salvar configurações", {
      code: error.code,
    });
    return { ok: false, message: "Não foi possível salvar as configurações." };
  }

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: "brand_settings_updated",
    message: "Configurações de identidade visual e modelos atualizadas.",
  });

  revalidatePath("/", "layout");
  revalidatePath("/configuracoes");
  return { ok: true, message: "Identidade visual salva com sucesso." };
}
