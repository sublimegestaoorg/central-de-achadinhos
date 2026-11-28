import "server-only";
import crypto from "node:crypto";
import { logEvent } from "@/lib/logger";
import type { AnalyzedAffiliateLink } from "@/lib/marketplaces/link-analyzer";

export interface OfficialProductMetadata {
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  currentPrice: number | null;
  previousPrice: number | null;
  currency: string;
  category: string | null;
  originalUrl: string | null;
  externalProductId: string | null;
  fetchedAt: string;
}

export interface OfficialLookupResult {
  fetched: boolean;
  provider: "mercadolivre_api" | "shopee_open_api" | "amazon_paapi" | "none";
  mode: "official_api" | "manual_fallback";
  reason: string;
  data: OfficialProductMetadata | null;
}

async function lookupMercadoLivreOfficial(
  externalId: string
): Promise<OfficialLookupResult> {
  const clientId = process.env.MERCADOLIVRE_CLIENT_ID?.trim();
  const clientSecret = process.env.MERCADOLIVRE_CLIENT_SECRET?.trim();
  const directAccessToken = process.env.MERCADOLIVRE_ACCESS_TOKEN?.trim();

  if (!directAccessToken && (!clientId || !clientSecret)) {
    return {
      fetched: false,
      provider: "mercadolivre_api",
      mode: "manual_fallback",
      reason:
        "Credenciais oficiais do Mercado Livre (MERCADOLIVRE_CLIENT_ID / MERCADOLIVRE_CLIENT_SECRET) não configuradas no backend. Preencha os dados manualmente.",
      data: null,
    };
  }

  try {
    let accessToken = directAccessToken ?? "";
    if (!accessToken && clientId && clientSecret) {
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
          fetched: false,
          provider: "mercadolivre_api",
          mode: "manual_fallback",
          reason: `Não foi possível autenticar na API oficial do Mercado Livre (HTTP ${tokenRes.status}). Preencha os dados manualmente.`,
          data: null,
        };
      }

      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      accessToken = tokenJson.access_token ?? "";
    }

    const itemRes = await fetch(
      `https://api.mercadolibre.com/items/${encodeURIComponent(externalId)}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
      }
    );

    if (!itemRes.ok) {
      return {
        fetched: false,
        provider: "mercadolivre_api",
        mode: "manual_fallback",
        reason: `A API oficial do Mercado Livre não retornou o item ${externalId} (HTTP ${itemRes.status}). Preencha manualmente.`,
        data: null,
      };
    }

    const item = (await itemRes.json()) as {
      id?: string;
      title?: string;
      price?: number;
      original_price?: number | null;
      currency_id?: string;
      permalink?: string;
      secure_thumbnail?: string;
      pictures?: Array<{ secure_url?: string }>;
      category_id?: string;
    };

    const currentPrice = typeof item.price === "number" ? item.price : null;
    const previousPrice =
      typeof item.original_price === "number" &&
      currentPrice !== null &&
      item.original_price > currentPrice
        ? item.original_price
        : null;

    return {
      fetched: true,
      provider: "mercadolivre_api",
      mode: "official_api",
      reason: "Dados obtidos via API oficial do Mercado Livre.",
      data: {
        title: item.title ?? null,
        description: null,
        imageUrl: item.pictures?.[0]?.secure_url ?? item.secure_thumbnail ?? null,
        currentPrice,
        previousPrice,
        currency: item.currency_id || "BRL",
        category: item.category_id ?? null,
        originalUrl: item.permalink ?? null,
        externalProductId: item.id ?? externalId,
        fetchedAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    logEvent("warning", "ml_official_lookup_failed", "Falha na consulta oficial Mercado Livre", {
      externalId,
      message: error instanceof Error ? error.message : "unknown",
    });
    return {
      fetched: false,
      provider: "mercadolivre_api",
      mode: "manual_fallback",
      reason:
        "Falha de comunicação com a API oficial do Mercado Livre. Continue com o preenchimento manual.",
      data: null,
    };
  }
}

async function lookupShopeeOfficial(externalId: string): Promise<OfficialLookupResult> {
  const appId = process.env.SHOPEE_AFFILIATE_APP_ID?.trim();
  const secret = process.env.SHOPEE_AFFILIATE_SECRET?.trim();

  if (!appId || !secret) {
    return {
      fetched: false,
      provider: "shopee_open_api",
      mode: "manual_fallback",
      reason:
        "Credenciais da Shopee Affiliate Open API (SHOPEE_AFFILIATE_APP_ID / SHOPEE_AFFILIATE_SECRET) não configuradas no backend. Preencha os dados manualmente.",
      data: null,
    };
  }

  const parts = externalId.split(".");
  const itemId = parts[1] ? Number(parts[1]) : Number.NaN;
  if (!Number.isFinite(itemId)) {
    return {
      fetched: false,
      provider: "shopee_open_api",
      mode: "manual_fallback",
      reason:
        "Link da Shopee sem identificador numérico de produto (shopId.itemId). Continue com o preenchimento manual.",
      data: null,
    };
  }

  try {
    const payload = JSON.stringify({
      query: `{ productOfferV2(itemId: ${itemId}, limit: 1) { nodes { productName priceMin priceMax imageUrl productLink offerLink } } }`,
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

    if (!res.ok) {
      return {
        fetched: false,
        provider: "shopee_open_api",
        mode: "manual_fallback",
        reason: `Shopee Affiliate Open API retornou HTTP ${res.status}. Continue com o preenchimento manual.`,
        data: null,
      };
    }

    const json = (await res.json()) as {
      data?: {
        productOfferV2?: {
          nodes?: Array<{
            productName?: string;
            priceMin?: string | number;
            priceMax?: string | number;
            imageUrl?: string;
            productLink?: string;
          }>;
        };
      };
    };

    const node = json.data?.productOfferV2?.nodes?.[0];
    if (!node) {
      return {
        fetched: false,
        provider: "shopee_open_api",
        mode: "manual_fallback",
        reason:
          "Produto não localizado na Shopee Affiliate Open API. Continue com o preenchimento manual.",
        data: null,
      };
    }

    const currentPrice = node.priceMin !== undefined ? Number(node.priceMin) : null;
    const maxPrice = node.priceMax !== undefined ? Number(node.priceMax) : null;
    const previousPrice =
      maxPrice !== null && currentPrice !== null && maxPrice > currentPrice ? maxPrice : null;

    return {
      fetched: true,
      provider: "shopee_open_api",
      mode: "official_api",
      reason: "Dados obtidos via Shopee Affiliate Open API.",
      data: {
        title: node.productName ?? null,
        description: null,
        imageUrl: node.imageUrl ?? null,
        currentPrice: currentPrice !== null && Number.isFinite(currentPrice) ? currentPrice : null,
        previousPrice:
          previousPrice !== null && Number.isFinite(previousPrice) ? previousPrice : null,
        currency: "BRL",
        category: null,
        originalUrl: node.productLink ?? null,
        externalProductId: externalId,
        fetchedAt: new Date().toISOString(),
      },
    };
  } catch (error) {
    logEvent("warning", "shopee_official_lookup_failed", "Falha na consulta oficial Shopee", {
      externalId,
      message: error instanceof Error ? error.message : "unknown",
    });
    return {
      fetched: false,
      provider: "shopee_open_api",
      mode: "manual_fallback",
      reason:
        "Falha ao consultar a Shopee Affiliate Open API. Continue com o preenchimento manual.",
      data: null,
    };
  }
}

async function lookupAmazonOfficial(asin: string): Promise<OfficialLookupResult> {
  const accessKey = process.env.AMAZON_PAAPI_ACCESS_KEY?.trim();
  const secretKey = process.env.AMAZON_PAAPI_SECRET_KEY?.trim();
  const partnerTag = process.env.AMAZON_PARTNER_TAG?.trim();

  if (!accessKey || !secretKey || !partnerTag) {
    return {
      fetched: false,
      provider: "amazon_paapi",
      mode: "manual_fallback",
      reason:
        "Credenciais da Amazon PA-API 5.0 (AMAZON_PAAPI_ACCESS_KEY / SECRET_KEY / PARTNER_TAG) não configuradas no backend. Preencha os dados manualmente sem scraping.",
      data: null,
    };
  }

  // Amazon PA-API 5.0 exige assinatura AWS SigV4 (GetItems em webservices.amazon.com.br).
  // Mantemos fallback manual honesto até ativação das credenciais homologadas da conta Associados.
  return {
    fetched: false,
    provider: "amazon_paapi",
    mode: "manual_fallback",
    reason: `ASIN ${asin} identificado com credenciais PA-API presentes; confirme os dados manualmente até validação final da conta Amazon Associados.`,
    data: null,
  };
}

/**
 * Consulta metadados do produto SOMENTE via integrações oficiais/autorizadas.
 * Nunca faz scraping de páginas HTML e sempre retorna fallback manual claro quando
 * a API oficial não está configurada ou o link é encurtado.
 */
export async function lookupOfficialProduct(
  analyzed: AnalyzedAffiliateLink
): Promise<OfficialLookupResult> {
  if (!analyzed.valid || !analyzed.marketplaceSlug) {
    return {
      fetched: false,
      provider: "none",
      mode: "manual_fallback",
      reason: analyzed.error ?? "Marketplace não identificado.",
      data: null,
    };
  }

  if (!analyzed.externalProductId) {
    return {
      fetched: false,
      provider:
        analyzed.marketplaceSlug === "mercadolivre"
          ? "mercadolivre_api"
          : analyzed.marketplaceSlug === "shopee"
            ? "shopee_open_api"
            : "amazon_paapi",
      mode: "manual_fallback",
      reason: analyzed.isShortLink
        ? `Link encurtado de ${analyzed.marketplaceName} identificado e preservado integralmente. Como não realizamos scraping, preencha os detalhes do produto manualmente (ou cole também a URL completa com ID oficial).`
        : `ID oficial do produto não encontrado na URL de ${analyzed.marketplaceName}. Preencha os dados manualmente.`,
      data: null,
    };
  }

  if (analyzed.marketplaceSlug === "mercadolivre") {
    return lookupMercadoLivreOfficial(analyzed.externalProductId);
  }
  if (analyzed.marketplaceSlug === "shopee") {
    return lookupShopeeOfficial(analyzed.externalProductId);
  }
  return lookupAmazonOfficial(analyzed.externalProductId);
}
