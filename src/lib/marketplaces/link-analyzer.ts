import type { MarketplaceSlug } from "@/types/database";

export interface AnalyzedAffiliateLink {
  valid: boolean;
  error?: string;
  rawUrl: string;
  marketplaceSlug: "mercadolivre" | "shopee" | "amazon" | null;
  marketplaceName: string | null;
  hostname: string | null;
  isShortLink: boolean;
  externalProductId: string | null;
  canonicalKey: string | null;
  preservedParams: Record<string, string>;
  affiliateIndicators: Record<string, string>;
  complianceNotice: string | null;
}

const AFFILIATE_PARAM_KEYS = new Set([
  "tag",
  "ref",
  "ref_",
  "linkcode",
  "camp",
  "creative",
  "creativeasin",
  "matt_word",
  "matt_tool",
  "matt_source",
  "matt_campaign_id",
  "matt_ad_group_id",
  "matt_match_type",
  "matt_network",
  "matt_device",
  "matt_creative",
  "mmp_pid",
  "af_siteid",
  "af_sub_siteid",
  "af_sub1",
  "af_sub2",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "uls_trackid",
  "smtt",
  "sp_atk",
  "xptdk",
]);

function matchesDomain(hostname: string, domains: string[]): boolean {
  const lower = hostname.toLowerCase();
  return domains.some((d) => lower === d || lower.endsWith(`.${d}`));
}

function extractMercadoLivreId(parsed: URL): string | null {
  const combined = `${parsed.pathname} ${parsed.hash}`;
  const match = combined.match(/\b(MLB)-?(\d{6,15})\b/i);
  if (match && match[1] && match[2]) {
    return `${match[1].toUpperCase()}${match[2]}`;
  }
  const pMatch = parsed.pathname.match(/\/p\/(MLB\d{6,15})/i);
  if (pMatch?.[1]) {
    return pMatch[1].toUpperCase();
  }
  const wid = parsed.searchParams.get("wid");
  if (wid && /^MLB\d{6,15}$/i.test(wid)) {
    return wid.toUpperCase();
  }
  return null;
}

function extractShopeeId(parsed: URL): string | null {
  const dashMatch = parsed.pathname.match(/-i\.(\d+)\.(\d+)/i);
  if (dashMatch?.[1] && dashMatch[2]) {
    return `${dashMatch[1]}.${dashMatch[2]}`;
  }
  const productMatch = parsed.pathname.match(/\/product\/(\d+)\/(\d+)/i);
  if (productMatch?.[1] && productMatch[2]) {
    return `${productMatch[1]}.${productMatch[2]}`;
  }
  return null;
}

function extractAmazonAsin(parsed: URL): string | null {
  const patterns = [
    /\/dp\/([A-Z0-9]{10})(?:[/?]|$)/i,
    /\/gp\/product\/([A-Z0-9]{10})(?:[/?]|$)/i,
    /\/gp\/aw\/d\/([A-Z0-9]{10})(?:[/?]|$)/i,
    /\/exec\/obidos\/ASIN\/([A-Z0-9]{10})(?:[/?]|$)/i,
  ];
  for (const regex of patterns) {
    const match = parsed.pathname.match(regex);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

function buildFallbackCanonicalPath(parsed: URL): string {
  const cleanHost = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const cleanPath = parsed.pathname.replace(/\/+$/, "").toLowerCase();
  return `${cleanHost}${cleanPath || "/"}`;
}

/**
 * Analisa qualquer link colado pelo usuário, identifica automaticamente o marketplace
 * (Mercado Livre, Shopee ou Amazon), preserva integralmente todos os parâmetros e
 * identificadores do link de afiliado e calcula a chave canônica para evitar duplicidade.
 */
export function analyzeAffiliateLink(inputUrl: string): AnalyzedAffiliateLink {
  const rawUrl = inputUrl.trim();
  if (!rawUrl) {
    return {
      valid: false,
      error: "Cole um link de afiliado válido.",
      rawUrl,
      marketplaceSlug: null,
      marketplaceName: null,
      hostname: null,
      isShortLink: false,
      externalProductId: null,
      canonicalKey: null,
      preservedParams: {},
      affiliateIndicators: {},
      complianceNotice: null,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      valid: false,
      error: "Formato de URL inválido. Inclua https:// no início do link.",
      rawUrl,
      marketplaceSlug: null,
      marketplaceName: null,
      hostname: null,
      isShortLink: false,
      externalProductId: null,
      canonicalKey: null,
      preservedParams: {},
      affiliateIndicators: {},
      complianceNotice: null,
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      valid: false,
      error: "Apenas links HTTP ou HTTPS são permitidos.",
      rawUrl,
      marketplaceSlug: null,
      marketplaceName: null,
      hostname: parsed.hostname,
      isShortLink: false,
      externalProductId: null,
      canonicalKey: null,
      preservedParams: {},
      affiliateIndicators: {},
      complianceNotice: null,
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const preservedParams: Record<string, string> = {};
  const affiliateIndicators: Record<string, string> = {};

  parsed.searchParams.forEach((value, key) => {
    preservedParams[key] = value;
    if (AFFILIATE_PARAM_KEYS.has(key.toLowerCase())) {
      affiliateIndicators[key] = value;
    }
  });

  // Mercado Livre
  if (matchesDomain(hostname, ["mercadolivre.com.br", "meli.la", "mercadolibre.com"])) {
    const isShortLink = matchesDomain(hostname, ["meli.la"]) || parsed.pathname.startsWith("/sec/");
    const externalProductId = extractMercadoLivreId(parsed);
    const canonicalKey = externalProductId
      ? `mercadolivre:${externalProductId}`
      : `mercadolivre:url:${buildFallbackCanonicalPath(parsed)}`;

    return {
      valid: true,
      rawUrl,
      marketplaceSlug: "mercadolivre",
      marketplaceName: "Mercado Livre",
      hostname,
      isShortLink,
      externalProductId,
      canonicalKey,
      preservedParams,
      affiliateIndicators,
      complianceNotice:
        "Divulgação Mercado Livre: informar claramente que é link de afiliado e que preço/estoque podem variar.",
    };
  }

  // Shopee
  if (matchesDomain(hostname, ["shopee.com.br", "s.shopee.com.br", "shope.ee"])) {
    const isShortLink = matchesDomain(hostname, ["s.shopee.com.br", "shope.ee"]);
    const externalProductId = extractShopeeId(parsed);
    const canonicalKey = externalProductId
      ? `shopee:${externalProductId}`
      : `shopee:url:${buildFallbackCanonicalPath(parsed)}`;

    return {
      valid: true,
      rawUrl,
      marketplaceSlug: "shopee",
      marketplaceName: "Shopee",
      hostname,
      isShortLink,
      externalProductId,
      canonicalKey,
      preservedParams,
      affiliateIndicators,
      complianceNotice:
        "Divulgação Shopee: usar apenas links oficiais de afiliado e sinalizar publicidade/afiliado.",
    };
  }

  // Amazon
  if (matchesDomain(hostname, ["amazon.com.br", "amzn.to", "a.co"])) {
    const isShortLink = matchesDomain(hostname, ["amzn.to", "a.co"]);
    const externalProductId = extractAmazonAsin(parsed);
    const canonicalKey = externalProductId
      ? `amazon:${externalProductId}`
      : `amazon:url:${buildFallbackCanonicalPath(parsed)}`;

    return {
      valid: true,
      rawUrl,
      marketplaceSlug: "amazon",
      marketplaceName: "Amazon",
      hostname,
      isShortLink,
      externalProductId,
      canonicalKey,
      preservedParams,
      affiliateIndicators,
      complianceNotice:
        'Amazon Associados: incluir aviso "Como associado da Amazon, ganho com compras qualificadas" e nunca mascarar o link.',
    };
  }

  return {
    valid: false,
    error: `Domínio "${hostname}" não reconhecido. Cole um link oficial do Mercado Livre, Shopee ou Amazon.`,
    rawUrl,
    marketplaceSlug: null,
    marketplaceName: null,
    hostname,
    isShortLink: false,
    externalProductId: null,
    canonicalKey: null,
    preservedParams,
    affiliateIndicators,
    complianceNotice: null,
  };
}

export function buildCanonicalKeyForProduct(
  slug: MarketplaceSlug,
  externalProductId: string | null | undefined,
  url: string
): string {
  if (externalProductId?.trim()) {
    return `${slug}:${externalProductId.trim().toUpperCase()}`;
  }
  const analyzed = analyzeAffiliateLink(url);
  if (analyzed.canonicalKey) return analyzed.canonicalKey;
  try {
    const parsed = new URL(url);
    return `${slug}:url:${buildFallbackCanonicalPath(parsed)}`;
  } catch {
    return `${slug}:raw:${url.trim().toLowerCase()}`;
  }
}
