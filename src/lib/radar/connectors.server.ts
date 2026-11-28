import "server-only";
import crypto from "node:crypto";
import { logEvent } from "@/lib/logger";
import type { OfferAvailability, RadarSourceType } from "@/types/radar";

export interface DiscoveredOfferRaw {
  marketplaceSlug: "mercadolivre" | "shopee" | "amazon";
  externalProductId: string | null;
  canonicalKey: string;
  title: string;
  description: string | null;
  category: string | null;
  imageUrl: string | null;
  originalUrl: string;
  affiliateUrl: string | null;
  currentPrice: number | null;
  sourcePreviousPrice: number | null;
  shippingCost: number | null;
  freeShipping: boolean | null;
  currency: string;
  commissionRate: number | null;
  availability: OfferAvailability;
  sourceType: RadarSourceType;
  expiresAt: string | null;
  couponCode: string | null;
}

export interface ConnectorSearchParams {
  keyword: string;
  category?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  limit?: number;
}

export interface ConnectorSearchResult {
  ok: boolean;
  status: "success" | "not_configured" | "rate_limited" | "error";
  marketplaceSlug: "mercadolivre" | "shopee" | "amazon";
  items: DiscoveredOfferRaw[];
  apiCallsMade: number;
  message: string;
}

/**
 * 1. MERCADO LIVRE — Busca oficial no catálogo MLB via OAuth 2.0.
 * Nota oficial: o programa de afiliados do ML Brasil não oferece API pública para gerar
 * link de afiliado automaticamente; o link original é trazido e o link de afiliado é
 * complementado via Portal do Afiliado ao converter em achadinho.
 */
export async function searchMercadoLivreOfficial(
  params: ConnectorSearchParams
): Promise<ConnectorSearchResult> {
  const directToken = process.env.MERCADOLIVRE_ACCESS_TOKEN?.trim();
  const clientId = process.env.MERCADOLIVRE_CLIENT_ID?.trim();
  const clientSecret = process.env.MERCADOLIVRE_CLIENT_SECRET?.trim();

  if (!directToken && (!clientId || !clientSecret)) {
    return {
      ok: false,
      status: "not_configured",
      marketplaceSlug: "mercadolivre",
      items: [],
      apiCallsMade: 0,
      message:
        "Credenciais OAuth do Mercado Livre (MERCADOLIVRE_CLIENT_ID / MERCADOLIVRE_CLIENT_SECRET ou MERCADOLIVRE_ACCESS_TOKEN) não configuradas no backend.",
    };
  }

  let apiCallsMade = 0;
  try {
    let token = directToken ?? "";
    if (!token && clientId && clientSecret) {
      apiCallsMade += 1;
      const tokenRes = await fetch("https://api.mercadolibre.com/oauth/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: clientId,
          client_secret: clientSecret,
        }),
        cache: "no-store",
      });
      if (!tokenRes.ok) {
        return {
          ok: false,
          status: "error",
          marketplaceSlug: "mercadolivre",
          items: [],
          apiCallsMade,
          message: `Falha OAuth no Mercado Livre (HTTP ${tokenRes.status}).`,
        };
      }
      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      token = tokenJson.access_token ?? "";
    }

    const searchUrl = new URL("https://api.mercadolibre.com/sites/MLB/search");
    searchUrl.searchParams.set("q", params.keyword);
    searchUrl.searchParams.set("limit", String(Math.min(params.limit ?? 10, 20)));
    if (params.minPrice !== null && params.minPrice !== undefined && params.maxPrice !== null && params.maxPrice !== undefined) {
      searchUrl.searchParams.set("price", `${params.minPrice}-${params.maxPrice}`);
    }

    apiCallsMade += 1;
    const res = await fetch(searchUrl.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (res.status === 429) {
      return {
        ok: false,
        status: "rate_limited",
        marketplaceSlug: "mercadolivre",
        items: [],
        apiCallsMade,
        message: "Limite de requisições (429) atingido na API do Mercado Livre.",
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: "error",
        marketplaceSlug: "mercadolivre",
        items: [],
        apiCallsMade,
        message: `API oficial do Mercado Livre retornou HTTP ${res.status}.`,
      };
    }

    const json = (await res.json()) as {
      results?: Array<{
        id?: string;
        title?: string;
        price?: number;
        original_price?: number | null;
        currency_id?: string;
        permalink?: string;
        thumbnail?: string;
        available_quantity?: number;
        shipping?: { free_shipping?: boolean };
        category_id?: string;
      }>;
    };

    const items: DiscoveredOfferRaw[] = (json.results ?? [])
      .filter((r) => Boolean(r.id && r.title && r.permalink))
      .map((r) => {
        const extId = String(r.id).toUpperCase();
        const currentPrice = typeof r.price === "number" ? r.price : null;
        const sourcePreviousPrice =
          typeof r.original_price === "number" && currentPrice !== null && r.original_price > currentPrice
            ? r.original_price
            : null;
        return {
          marketplaceSlug: "mercadolivre",
          externalProductId: extId,
          canonicalKey: `mercadolivre:${extId}`,
          title: r.title!,
          description: null,
          category: params.category || r.category_id || null,
          imageUrl: r.thumbnail ? r.thumbnail.replace(/^http:\/\//, "https://") : null,
          originalUrl: r.permalink!,
          affiliateUrl: null,
          currentPrice,
          sourcePreviousPrice,
          shippingCost: r.shipping?.free_shipping ? 0 : null,
          freeShipping: r.shipping?.free_shipping ?? null,
          currency: r.currency_id || "BRL",
          commissionRate: null,
          availability:
            typeof r.available_quantity === "number"
              ? r.available_quantity === 0
                ? "out_of_stock"
                : r.available_quantity <= 5
                  ? "low_stock"
                  : "in_stock"
              : "unknown",
          sourceType: "official_api",
          expiresAt: null,
          couponCode: null,
        };
      });

    return {
      ok: true,
      status: "success",
      marketplaceSlug: "mercadolivre",
      items,
      apiCallsMade,
      message: `${items.length} produto(s) retornados pela API oficial do Mercado Livre.`,
    };
  } catch (err) {
    logEvent("warning", "radar_ml_connector_error", "Falha no conector Mercado Livre", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return {
      ok: false,
      status: "error",
      marketplaceSlug: "mercadolivre",
      items: [],
      apiCallsMade,
      message: "Erro de rede ao consultar a API oficial do Mercado Livre.",
    };
  }
}

/**
 * 2. SHOPEE — Affiliate Open API Brasil (GraphQL POST com assinatura SHA-256).
 * Retorna offerLink oficial com rastreio e commissionRate oficial quando disponíveis.
 */
export async function searchShopeeOfficial(
  params: ConnectorSearchParams
): Promise<ConnectorSearchResult> {
  const appId = process.env.SHOPEE_AFFILIATE_APP_ID?.trim();
  const secret = process.env.SHOPEE_AFFILIATE_SECRET?.trim();

  if (!appId || !secret) {
    return {
      ok: false,
      status: "not_configured",
      marketplaceSlug: "shopee",
      items: [],
      apiCallsMade: 0,
      message:
        "Credenciais da Shopee Affiliate Open API (SHOPEE_AFFILIATE_APP_ID / SHOPEE_AFFILIATE_SECRET) não configuradas no backend.",
    };
  }

  try {
    const safeKeyword = params.keyword.replace(/["\\]/g, " ").trim();
    const limit = Math.min(params.limit ?? 10, 20);
    const payload = JSON.stringify({
      query: `{ productOfferV2(keyword: "${safeKeyword}", limit: ${limit}, page: 1) { nodes { itemId shopId productName commissionRate priceMin priceMax imageUrl productLink offerLink periodEndTime } } }`,
    });

    const timestamp = Math.floor(Date.now() / 1000);
    const signature = crypto
      .createHash("sha256")
      .update(`${appId}${timestamp}${payload}${secret}`)
      .digest("hex");

    const res = await fetch("https://open-api.affiliate.shopee.com.br/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`,
      },
      body: payload,
      cache: "no-store",
    });

    if (res.status === 429) {
      return {
        ok: false,
        status: "rate_limited",
        marketplaceSlug: "shopee",
        items: [],
        apiCallsMade: 1,
        message: "Limite de requisições (429) atingido na Shopee Affiliate Open API.",
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        status: "error",
        marketplaceSlug: "shopee",
        items: [],
        apiCallsMade: 1,
        message: `Shopee Affiliate Open API retornou HTTP ${res.status}. Verifique credenciais e IP autorizado.`,
      };
    }

    const json = (await res.json()) as {
      data?: {
        productOfferV2?: {
          nodes?: Array<{
            itemId?: string | number;
            shopId?: string | number;
            productName?: string;
            commissionRate?: string | number;
            priceMin?: string | number;
            priceMax?: string | number;
            imageUrl?: string;
            productLink?: string;
            offerLink?: string;
            periodEndTime?: number;
          }>;
        };
      };
    };

    const nodes = json.data?.productOfferV2?.nodes ?? [];
    const items: DiscoveredOfferRaw[] = nodes
      .filter((n) => Boolean(n.productName && (n.productLink || n.offerLink)))
      .map((n) => {
        const extId = n.shopId && n.itemId ? `${n.shopId}.${n.itemId}` : n.itemId ? String(n.itemId) : null;
        const currentPrice = n.priceMin !== undefined ? Number(n.priceMin) : null;
        const maxPrice = n.priceMax !== undefined ? Number(n.priceMax) : null;
        const sourcePreviousPrice =
          currentPrice !== null && maxPrice !== null && maxPrice > currentPrice ? maxPrice : null;
        const commRaw = n.commissionRate !== undefined ? Number(n.commissionRate) : null;
        const commissionRate =
          commRaw !== null && Number.isFinite(commRaw)
            ? commRaw <= 1
              ? Number((commRaw * 100).toFixed(2))
              : Number(commRaw.toFixed(2))
            : null;

        return {
          marketplaceSlug: "shopee",
          externalProductId: extId,
          canonicalKey: extId
            ? `shopee:${extId}`
            : `shopee:url:${(n.productLink ?? n.offerLink ?? "").toLowerCase()}`,
          title: n.productName!,
          description: null,
          category: params.category || null,
          imageUrl: n.imageUrl ?? null,
          originalUrl: n.productLink || n.offerLink!,
          affiliateUrl: n.offerLink ?? null,
          currentPrice: currentPrice !== null && Number.isFinite(currentPrice) ? currentPrice : null,
          sourcePreviousPrice:
            sourcePreviousPrice !== null && Number.isFinite(sourcePreviousPrice)
              ? sourcePreviousPrice
              : null,
          shippingCost: null,
          freeShipping: null,
          currency: "BRL",
          commissionRate,
          availability: "in_stock",
          sourceType: "official_api",
          expiresAt:
            typeof n.periodEndTime === "number" && n.periodEndTime > 0
              ? new Date(n.periodEndTime * 1000).toISOString()
              : null,
          couponCode: null,
        };
      });

    return {
      ok: true,
      status: "success",
      marketplaceSlug: "shopee",
      items,
      apiCallsMade: 1,
      message: `${items.length} oferta(s) retornadas pela Shopee Affiliate Open API.`,
    };
  } catch (err) {
    logEvent("warning", "radar_shopee_connector_error", "Falha no conector Shopee", {
      message: err instanceof Error ? err.message : "unknown",
    });
    return {
      ok: false,
      status: "error",
      marketplaceSlug: "shopee",
      items: [],
      apiCallsMade: 1,
      message: "Erro de comunicação com a Shopee Affiliate Open API.",
    };
  }
}

/**
 * 3. AMAZON ASSOCIADOS BRASIL — Creators API / PA-API 5.0.
 * Requer conta Amazon Associados aprovada com vendas qualificadas (ex.: >= 10 vendas em 30 dias)
 * para desbloquear acesso oficial. Nunca realiza scraping e informa claramente a limitação.
 */
export async function searchAmazonOfficial(
  params: ConnectorSearchParams
): Promise<ConnectorSearchResult> {
  const accessKey = process.env.AMAZON_PAAPI_ACCESS_KEY?.trim();
  const secretKey = process.env.AMAZON_PAAPI_SECRET_KEY?.trim();
  const partnerTag = process.env.AMAZON_PARTNER_TAG?.trim();

  if (!accessKey || !secretKey || !partnerTag) {
    return {
      ok: false,
      status: "not_configured",
      marketplaceSlug: "amazon",
      items: [],
      apiCallsMade: 0,
      message:
        "Credenciais da Amazon Creators API / PA-API 5.0 (AMAZON_PAAPI_ACCESS_KEY, AMAZON_PAAPI_SECRET_KEY, AMAZON_PARTNER_TAG) não configuradas. Lembrete: a Amazon exige vendas qualificadas recentes (ex.: 10 vendas em 30 dias) para liberar acesso à API. Utilize cadastro manual de oportunidades enquanto não desbloqueada.",
    };
  }

  return {
    ok: false,
    status: "not_configured",
    marketplaceSlug: "amazon",
    items: [],
    apiCallsMade: 0,
    message: `Consulta "${params.keyword}" aguardando ativação homologada da Amazon Creators API (amazon.com.br, pt_BR) com assinatura oficial. Sem scraping — use cadastro manual de oportunidades da Amazon Associados.`,
  };
}

export async function runMarketplaceConnector(
  slug: "mercadolivre" | "shopee" | "amazon",
  params: ConnectorSearchParams
): Promise<ConnectorSearchResult> {
  if (slug === "mercadolivre") return searchMercadoLivreOfficial(params);
  if (slug === "shopee") return searchShopeeOfficial(params);
  return searchAmazonOfficial(params);
}
