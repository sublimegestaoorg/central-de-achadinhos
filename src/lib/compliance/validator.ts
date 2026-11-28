import { computePublicationContentHash } from "@/lib/security/crypto";
import type {
  ComplianceRule,
  MarketplaceSlug,
  PublicationJobStatus,
  PublicationMediaType,
  SocialChannelType,
  SocialPlatform,
} from "@/types/database";

export interface ComplianceIssue {
  code: string;
  severity: "blocking" | "warning";
  message: string;
}

export interface PublicationComplianceInput {
  status: PublicationJobStatus;
  approvedBy: string | null;
  approvedContentHash: string | null;
  caption: string;
  mediaUrls: string[];
  mediaType: PublicationMediaType;
  socialChannelId: string;
  channelPlatform: SocialPlatform;
  channelType: SocialChannelType;
  affiliateLinkId: string | null;
  affiliateUrl: string | null;
  marketplaceSlug: MarketplaceSlug;
  productPriceConfirmed: boolean;
  productPromoPrice: number | null;
  productCouponCode: string | null;
  productImagePermissionConfirmed: boolean;
  rules: Array<Pick<ComplianceRule, "rule_code" | "title" | "severity" | "channel_platform" | "confirmed_by_owner" | "is_active">>;
}

export interface PublicationComplianceResult {
  canAutoPublish: boolean;
  approvalValid: boolean;
  currentContentHash: string;
  blockingIssues: ComplianceIssue[];
  warnings: ComplianceIssue[];
}

const DISCLOSURE_PATTERNS = [
  /#publi\b/i,
  /\bpublicidade\b/i,
  /link\s+de\s+afiliad[oa]/i,
  /\bafiliad[oa]\b/i,
  /associad[oa]\s+da\s+amazon/i,
  /\bparceria\s+paga\b/i,
];

const PRICE_MENTION_PATTERN = /R\$\s*\d+/i;

/**
 * Valida todas as travas de segurança, aprovação humana explícita e conformidade
 * específicas por marketplace × canal antes de qualquer publicação ou agendamento.
 * Se uma regra obrigatória não estiver confirmada, bloqueia a publicação automática.
 */
export function evaluatePublicationCompliance(
  input: PublicationComplianceInput
): PublicationComplianceResult {
  const blockingIssues: ComplianceIssue[] = [];
  const warnings: ComplianceIssue[] = [];

  const currentContentHash = computePublicationContentHash({
    caption: input.caption,
    mediaUrls: input.mediaUrls,
    socialChannelId: input.socialChannelId,
    affiliateLinkId: input.affiliateLinkId,
    mediaType: input.mediaType,
  });

  // 1. Trava obrigatória de aprovação humana explícita + integridade pós-edição
  const isApprovedStatus = input.status === "approved" || input.status === "scheduled";
  const hashMatches = Boolean(
    input.approvedContentHash && input.approvedContentHash === currentContentHash
  );
  const approvalValid = Boolean(isApprovedStatus && input.approvedBy && hashMatches);

  if (!isApprovedStatus || !input.approvedBy) {
    blockingIssues.push({
      code: "APPROVAL_REQUIRED",
      severity: "blocking",
      message:
        "Publicação bloqueada: é obrigatória a aprovação humana explícita na Central de Aprovação.",
    });
  } else if (!hashMatches) {
    blockingIssues.push({
      code: "APPROVAL_INVALIDATED_BY_EDIT",
      severity: "blocking",
      message:
        "O conteúdo foi alterado após a aprovação anterior. Uma nova aprovação humana é obrigatória.",
    });
  }

  // 2. Divulgação clara de publicidade / link de afiliado
  const hasDisclosure = DISCLOSURE_PATTERNS.some((rx) => rx.test(input.caption));
  if (!hasDisclosure) {
    blockingIssues.push({
      code: "MISSING_AFFILIATE_DISCLOSURE",
      severity: "blocking",
      message:
        'Inclua identificação clara de publicidade/afiliado na legenda (ex.: "#publi" ou "Link de afiliado").',
    });
  }

  // 3. Regras específicas por marketplace × canal (nunca presumir permissão cruzada)
  if (input.marketplaceSlug === "amazon") {
    if (!/associad[oa]\s+da\s+amazon/i.test(input.caption)) {
      warnings.push({
        code: "AMAZON_STATEMENT_RECOMMENDED",
        severity: "warning",
        message:
          'Para Amazon Associados, inclua a declaração "Como associado da Amazon, ganho com compras qualificadas".',
      });
    }
    if (
      input.channelPlatform === "whatsapp" &&
      (input.channelType === "whatsapp_business_group" ||
        input.channelType === "whatsapp_official_api")
    ) {
      warnings.push({
        code: "AMAZON_WHATSAPP_CHANNEL_CHECK",
        severity: "warning",
        message:
          "Confirme se este canal WhatsApp (grupo/mensagem individual) está cadastrado e em conformidade com as políticas do programa Amazon Associados.",
      });
    }
  }

  // 4. Regra de preços, descontos e cupons confirmados
  if (PRICE_MENTION_PATTERN.test(input.caption) && !input.productPriceConfirmed) {
    blockingIssues.push({
      code: "UNCONFIRMED_PRICE_IN_CAPTION",
      severity: "blocking",
      message:
        "A legenda menciona preço em R$, mas o preço do produto não está confirmado. Confirme o preço ou remova o valor da legenda.",
    });
  }

  if (/\bcupom\b/i.test(input.caption) && !input.productCouponCode) {
    warnings.push({
      code: "COUPON_NOT_REGISTERED",
      severity: "warning",
      message:
        "A legenda menciona cupom, mas nenhum código de cupom ativo está cadastrado no produto.",
    });
  }

  // 5. Restrições específicas do canal Instagram (API Oficial Meta)
  if (input.channelPlatform === "instagram") {
    if (input.caption.length > 2200) {
      blockingIssues.push({
        code: "INSTAGRAM_CAPTION_TOO_LONG",
        severity: "blocking",
        message: "A legenda excede o limite oficial de 2.200 caracteres do Instagram.",
      });
    }
    if (input.mediaUrls.length === 0) {
      blockingIssues.push({
        code: "INSTAGRAM_MEDIA_REQUIRED",
        severity: "blocking",
        message:
          "A API oficial do Instagram exige uma mídia válida (imagem ou vídeo) para publicar no Feed, Reels ou Stories.",
      });
    } else if (!input.productImagePermissionConfirmed) {
      warnings.push({
        code: "MEDIA_PERMISSION_REVIEW",
        severity: "warning",
        message:
          "Confirme a permissão de uso da imagem/mídia promocional conforme as regras do marketplace.",
      });
    }
  }

  // 6. Restrições específicas do WhatsApp (nunca automatizar Status ou Grupos)
  if (
    input.channelType === "whatsapp_business_status" ||
    input.channelType === "whatsapp_business_group"
  ) {
    warnings.push({
      code: "WHATSAPP_ASSISTED_ONLY",
      severity: "warning",
      message:
        "WhatsApp Status e Grupos operam exclusivamente em compartilhamento assistido no aplicativo WhatsApp Business (a API oficial não publica automaticamente nesses formatos).",
    });
  }

  // 7. Regras cadastradas em compliance_rules não confirmadas pelo proprietário
  for (const rule of input.rules) {
    if (!rule.is_active) continue;
    if (rule.channel_platform !== "all" && rule.channel_platform !== input.channelPlatform) {
      continue;
    }
    if (rule.severity === "blocking" && !rule.confirmed_by_owner) {
      blockingIssues.push({
        code: `UNCONFIRMED_RULE_${rule.rule_code}`,
        severity: "blocking",
        message: `Regra obrigatória não confirmada para este marketplace/canal: ${rule.title}. Revise e confirme antes de publicar.`,
      });
    }
  }

  return {
    canAutoPublish: blockingIssues.length === 0,
    approvalValid,
    currentContentHash,
    blockingIssues,
    warnings,
  };
}
