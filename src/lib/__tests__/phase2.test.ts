import { describe, expect, it } from "vitest";
import {
  analyzeAffiliateLink,
  buildCanonicalKeyForProduct,
} from "@/lib/marketplaces/link-analyzer";
import {
  AI_CONTENT_FIELDS,
  buildFactualProductPromptData,
  estimateGeminiCostUsd,
} from "@/lib/ai/content-fields";
import {
  aiGenerateRequestSchema,
  creativeAssetSaveSchema,
  productContentSaveSchema,
} from "@/lib/validations";

describe("Fase 2 — Cadastro inteligente, detecção e preservação de links", () => {
  it("1. Identifica link do Mercado Livre, extrai MLB ID e preserva parâmetros de afiliado", () => {
    const url =
      "https://produto.mercadolivre.com.br/MLB-3928475610-fone-bluetooth-_JM?matt_word=achadinhos&matt_tool=123456&utm_source=ig";
    const res = analyzeAffiliateLink(url);

    expect(res.valid).toBe(true);
    expect(res.marketplaceSlug).toBe("mercadolivre");
    expect(res.externalProductId).toBe("MLB3928475610");
    expect(res.canonicalKey).toBe("mercadolivre:MLB3928475610");
    expect(res.rawUrl).toBe(url);
    expect(res.preservedParams.matt_word).toBe("achadinhos");
    expect(res.preservedParams.matt_tool).toBe("123456");
    expect(res.affiliateIndicators.matt_tool).toBe("123456");
  });

  it("2. Identifica link da Shopee (longo e encurtado) e preserva parâmetros", () => {
    const longUrl =
      "https://shopee.com.br/Cafeteira-Eletrica-i.123456.78901234?mmp_pid=an_181234&af_siteid=canal1";
    const resLong = analyzeAffiliateLink(longUrl);

    expect(resLong.valid).toBe(true);
    expect(resLong.marketplaceSlug).toBe("shopee");
    expect(resLong.externalProductId).toBe("123456.78901234");
    expect(resLong.canonicalKey).toBe("shopee:123456.78901234");
    expect(resLong.preservedParams.mmp_pid).toBe("an_181234");

    const shortUrl = "https://s.shopee.com.br/5fXyZ123";
    const resShort = analyzeAffiliateLink(shortUrl);
    expect(resShort.valid).toBe(true);
    expect(resShort.marketplaceSlug).toBe("shopee");
    expect(resShort.isShortLink).toBe(true);
    expect(resShort.rawUrl).toBe(shortUrl);
  });

  it("3. Identifica link da Amazon, extrai ASIN e preserva tag de associado", () => {
    const url =
      "https://www.amazon.com.br/dp/B0BSHF7WHW?tag=meuperfil-20&linkCode=ll1&ref_=as_li_ss_tl";
    const res = analyzeAffiliateLink(url);

    expect(res.valid).toBe(true);
    expect(res.marketplaceSlug).toBe("amazon");
    expect(res.externalProductId).toBe("B0BSHF7WHW");
    expect(res.canonicalKey).toBe("amazon:B0BSHF7WHW");
    expect(res.preservedParams.tag).toBe("meuperfil-20");
    expect(res.complianceNotice).toContain("associado da Amazon");
  });

  it("10. Previne duplicidade gerando a mesma canonicalKey para URLs diferentes do mesmo item", () => {
    const k1 = buildCanonicalKeyForProduct(
      "amazon",
      null,
      "https://www.amazon.com.br/Nome-Produto/dp/B0BSHF7WHW?tag=contaA-20"
    );
    const k2 = buildCanonicalKeyForProduct(
      "amazon",
      null,
      "https://www.amazon.com.br/gp/product/B0BSHF7WHW?tag=contaB-20&utm_source=wa"
    );
    expect(k1).toBe("amazon:B0BSHF7WHW");
    expect(k1).toBe(k2);
  });
});

describe("Fase 2 — IA factual (9 conteúdos), custo e validações", () => {
  it("5. Define exatamente os 9 campos obrigatórios e proíbe inventar preços/cupons não confirmados", () => {
    expect(AI_CONTENT_FIELDS).toHaveLength(9);

    const promptUnconfirmed = buildFactualProductPromptData({
      title: "Air Fryer 5L",
      marketplaceName: "Mercado Livre",
      marketplaceSlug: "mercadolivre",
      currentPrice: 299.9,
      priceConfirmed: false,
      couponCode: null,
      affiliateUrl: "https://meli.la/abc123",
    });

    expect(promptUnconfirmed).toContain("PROIBIDO inventar ou mencionar qualquer valor numérico");
    expect(promptUnconfirmed).toContain("Cupom: NENHUM");
    expect(promptUnconfirmed).toContain("https://meli.la/abc123");
  });

  it("5b. Calcula custo estimado em USD para Gemini Flash e valida payload de geração", () => {
    const cost = estimateGeminiCostUsd("gemini-2.5-flash", 1000, 800);
    expect(cost).toBeGreaterThan(0);
    expect(cost).toBeLessThan(0.01);

    const validReq = aiGenerateRequestSchema.safeParse({
      mode: "all",
      product: {
        title: "Liquidificador Inox",
        marketplaceName: "Shopee",
        marketplaceSlug: "shopee",
        currentPrice: 149.9,
        previousPrice: 199.9,
        discountPercent: 25,
        priceConfirmed: true,
        couponCode: "OFERTA10",
        affiliateUrl: "https://s.shopee.com.br/abc",
      },
    });
    expect(validReq.success).toBe(true);
  });

  it("6, 7, 8, 9. Valida salvamento de conteúdo versionado, artes (Feed/Stories/Status) e envio para aprovação", () => {
    const contentOk = productContentSaveSchema.safeParse({
      product_id: "550e8400-e29b-41d4-a716-446655440000",
      status: "pending_approval",
      generation_source: "hybrid",
      commercial_title: "Liquidificador Inox com 25% OFF",
      instagram_caption: "Confira o achadinho! #publi Link de afiliado.",
      send_to_approval: true,
      social_channel_id: "550e8400-e29b-41d4-a716-446655440001",
    });
    expect(contentOk.success).toBe(true);

    const artOk = creativeAssetSaveSchema.safeParse({
      product_id: "550e8400-e29b-41d4-a716-446655440000",
      format: "stories",
      headline: "Achadinho do dia",
      show_price: true,
      show_discount: true,
      show_coupon: false,
      use_product_image: true,
      disclosure_badge: "Publi · Link de afiliado",
      status: "pending_approval",
    });
    expect(artOk.success).toBe(true);
  });
});
