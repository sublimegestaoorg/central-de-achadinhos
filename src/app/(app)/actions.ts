"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recordAuditLog } from "@/lib/supabase/workspace";
import { logEvent } from "@/lib/logger";
import {
  affiliateAccountSchema,
  brandSettingsSchema,
  complianceRuleSchema,
  productFormSchema,
  publicationJobCreateSchema,
  socialChannelUpdateSchema,
} from "@/lib/validations";
import { getMarketplaceAdapter } from "@/lib/marketplaces/adapters";
import type { ProductStatus, PublicationTemplate } from "@/types/database";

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
}): Promise<ActionResult<{ productId: string }>> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error };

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

  // Valida marketplace e domínio do adaptador oficial (aviso/bloqueio básico)
  const { data: marketplace, error: mktErr } = await supabase
    .from("marketplaces")
    .select("id, name, adapter_key")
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

  const { data: insertedProduct, error: prodError } = await supabase
    .from("products")
    .insert({
      user_id: user.id,
      marketplace_id: data.marketplace_id,
      title: data.title,
      description: data.description || null,
      category: data.category || null,
      external_product_id: data.external_product_id || null,
      original_url: data.original_url,
      image_url: input.image_url || null,
      original_price: data.original_price,
      promo_price: data.promo_price,
      currency: "BRL",
      coupon_code: data.coupon_code || null,
      status: data.status,
      notes: data.notes || null,
    })
    .select("id")
    .single();

  if (prodError || !insertedProduct) {
    logEvent("error", "product_create_failed", "Erro ao inserir produto", {
      code: prodError?.code,
    });
    return { ok: false, message: "Não foi possível cadastrar o achadinho. Tente novamente." };
  }

  const { data: insertedLink, error: linkError } = await supabase
    .from("affiliate_links")
    .insert({
      user_id: user.id,
      product_id: insertedProduct.id,
      marketplace_id: data.marketplace_id,
      affiliate_account_id: data.affiliate_account_id,
      affiliate_url: data.affiliate_url,
      utm_source: data.utm_source || null,
      utm_medium: data.utm_medium || null,
      utm_campaign: data.utm_campaign || null,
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
    message: `Achadinho "${data.title}" cadastrado (${marketplace.name}).`,
    publicationJobId: createdJobId,
    payload: { product_id: insertedProduct.id, marketplace_id: data.marketplace_id },
  });

  revalidatePath("/");
  revalidatePath("/produtos");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/radar");
  revalidatePath("/relatorios");

  return {
    ok: true,
    message: createdJobId
      ? "Achadinho cadastrado e enviado para a Central de Aprovação."
      : "Achadinho cadastrado com sucesso.",
    data: { productId: insertedProduct.id },
  };
}

export async function updateProductStatusAction(
  productId: string,
  status: ProductStatus
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
  decision: "approved" | "rejected" | "draft";
  rejectionReason?: string;
}): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error };

  const updates: Record<string, unknown> = {
    status: input.decision,
  };

  if (input.decision === "approved") {
    updates.approved_by = ctx.user.id;
    updates.approved_at = new Date().toISOString();
    updates.rejection_reason = null;
  } else if (input.decision === "rejected") {
    updates.rejection_reason = input.rejectionReason?.trim() || "Rejeitada na revisão.";
  } else {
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

  await recordAuditLog({
    userId: ctx.user.id,
    level: "audit",
    eventType: `publication_${input.decision}`,
    message:
      input.decision === "approved"
        ? "Oferta aprovada na Central de Aprovação."
        : input.decision === "rejected"
          ? `Oferta rejeitada: ${input.rejectionReason?.trim() || "sem observação"}.`
          : "Oferta devolvida para rascunho.",
    publicationJobId: input.jobId,
  });

  revalidatePath("/");
  revalidatePath("/aprovacao");
  revalidatePath("/publicacoes");
  revalidatePath("/calendario");
  revalidatePath("/relatorios");
  return { ok: true, message: "Decisão registrada com sucesso." };
}

export async function schedulePublicationJobAction(
  jobId: string,
  scheduledForLocal: string
): Promise<ActionResult> {
  const ctx = await getAuthenticatedActionContext();
  if ("error" in ctx) return { ok: false, message: ctx.error };

  const date = new Date(scheduledForLocal);
  if (Number.isNaN(date.getTime())) {
    return { ok: false, message: "Informe uma data e hora válidas para agendamento." };
  }

  const { error } = await ctx.supabase
    .from("publication_jobs")
    .update({
      scheduled_for: date.toISOString(),
      status: "scheduled",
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
    message: `Publicação agendada para ${date.toLocaleString("pt-BR")}.`,
    publicationJobId: jobId,
  });

  revalidatePath("/");
  revalidatePath("/calendario");
  revalidatePath("/aprovacao");
  return { ok: true, message: "Publicação agendada no calendário." };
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
  if ("error" in ctx) return { ok: false, message: ctx.error };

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
