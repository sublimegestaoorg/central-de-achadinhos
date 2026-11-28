import { describe, expect, it } from "vitest";
import { getMarketplaceAdapter } from "@/lib/marketplaces/adapters";
import { getContrastingTextColor, renderPublicationTemplate } from "@/lib/brand";
import { brandSettingsSchema, productFormSchema } from "@/lib/validations";
import { calculateDiscountPercent, sanitizeStorageFileName } from "@/lib/utils";

describe("Adaptadores de Marketplace", () => {
  it("valida domínios oficiais do Mercado Livre, Shopee e Amazon", () => {
    const ml = getMarketplaceAdapter("mercadolivre");
    const shopee = getMarketplaceAdapter("shopee");
    const amazon = getMarketplaceAdapter("amazon");

    expect(ml?.validateProductUrl("https://www.mercadolivre.com.br/item-123").valid).toBe(true);
    expect(ml?.validateProductUrl("https://meli.la/abc").valid).toBe(true);
    expect(ml?.validateProductUrl("https://evil.example.com/item").valid).toBe(false);

    expect(shopee?.validateProductUrl("https://shopee.com.br/produto").valid).toBe(true);
    expect(shopee?.validateProductUrl("https://shope.ee/xyz").valid).toBe(true);
    expect(shopee?.validateProductUrl("https://amazon.com.br/dp/123").valid).toBe(false);

    expect(amazon?.validateProductUrl("https://www.amazon.com.br/dp/B000123").valid).toBe(true);
    expect(amazon?.validateProductUrl("https://amzn.to/abc123").valid).toBe(true);
    expect(amazon?.validateProductUrl("https://mercadolivre.com.br/item").valid).toBe(false);
  });
});

describe("Validação de formulários (Zod)", () => {
  it("rejeita preço promocional maior que o preço original", () => {
    const res = productFormSchema.safeParse({
      marketplace_id: "550e8400-e29b-41d4-a716-446655440000",
      title: "Produto Teste",
      original_url: "https://www.mercadolivre.com.br/produto",
      affiliate_url: "https://meli.la/teste",
      original_price: "100.00",
      promo_price: "150.00",
      status: "active",
    });
    expect(res.success).toBe(false);
  });

  it("aceita configuração válida de identidade visual", () => {
    const res = brandSettingsSchema.safeParse({
      profile_name: "Meu Perfil Achadinhos",
      instagram_handle: "@meu_perfil",
      primary_color: "#18181B",
      secondary_color: "#F4F4F5",
      accent_color: "#0EA5E9",
      typography_font: "plus-jakarta-sans",
      publication_templates: [],
    });
    expect(res.success).toBe(true);
  });
});

describe("Identidade visual e utilitários", () => {
  it("calcula contraste legível para cores escuras e claras", () => {
    expect(getContrastingTextColor("#18181B")).toBe("#FFFFFF");
    expect(getContrastingTextColor("#F4F4F5")).toBe("#18181B");
  });

  it("renderiza variáveis de modelo de publicação", () => {
    const text = renderPublicationTemplate(
      {
        id: "t1",
        name: "Teste",
        channel: "all",
        body: "{{titulo}} por {{preco_promocional}} {{cupom}} {{link}}",
        cta: "Confira",
        hashtags: "#ofertas",
      },
      {
        titulo: "Cafeteira",
        preco_promocional: "R$ 199,90",
        cupom: "CAFE10",
        link: "https://amzn.to/abc",
      }
    );
    expect(text).toContain("Cafeteira por R$ 199,90 Cupom: CAFE10 https://amzn.to/abc");
    expect(text).toContain("#ofertas");
  });

  it("calcula percentual de desconto e sanitiza nomes de arquivo", () => {
    expect(calculateDiscountPercent(200, 150)).toBe(25);
    expect(calculateDiscountPercent(100, 120)).toBeNull();
    expect(sanitizeStorageFileName("Foto Oferta Especial (1).PNG")).toBe(
      "foto-oferta-especial-1-.png"
    );
  });
});
