import { describe, expect, it } from "vitest";
import {
  analyzePriceHistory,
  computeVerifiedDiscount,
} from "@/lib/radar/price-comparator";
import {
  calculateOfferScore,
  evaluateRadarAlertTriggers,
} from "@/lib/radar/scoring";
import { DEFAULT_RADAR_SETTINGS } from "@/types/radar";

describe("Fase 4 — Comparador de preços, histórico observado e cálculo de desconto", () => {
  it("7 e 8. Calcula desconto apenas quando preços são válidos e comparáveis", () => {
    expect(computeVerifiedDiscount(150, 200)).toBe(25);
    expect(computeVerifiedDiscount(200, 150)).toBeNull();
    expect(computeVerifiedDiscount(0, 100)).toBeNull();
    expect(computeVerifiedDiscount(100, null)).toBeNull();
  });

  it("7. Nunca afirma menor preço histórico quando há histórico insuficiente (< 5 coletas ou < 7 dias)", () => {
    const now = new Date("2026-11-28T12:00:00Z").getTime();
    const shortHistory = analyzePriceHistory({
      currentPrice: 120,
      sourcePreviousPrice: 180,
      historyPoints: [
        { price: 150, recordedAt: "2026-11-27T10:00:00Z" },
        { price: 120, recordedAt: "2026-11-28T10:00:00Z" },
      ],
      dataFetchedAt: "2026-11-28T10:00:00Z",
      nowMs: now,
    });

    expect(shortHistory.discountVsSourcePercent).toBe(33);
    expect(shortHistory.canClaimHistoricalLow).toBe(false);
    expect(shortHistory.historicalStatusNote).toContain("insuficiente");

    // Com >= 5 pontos distribuídos por >= 7 dias e preço atual no mínimo -> comprova!
    const validHistory = analyzePriceHistory({
      currentPrice: 110,
      sourcePreviousPrice: 180,
      historyPoints: [
        { price: 170, recordedAt: "2026-11-18T10:00:00Z" },
        { price: 165, recordedAt: "2026-11-20T10:00:00Z" },
        { price: 150, recordedAt: "2026-11-22T10:00:00Z" },
        { price: 140, recordedAt: "2026-11-25T10:00:00Z" },
        { price: 110, recordedAt: "2026-11-28T10:00:00Z" },
      ],
      dataFetchedAt: "2026-11-28T10:00:00Z",
      nowMs: now,
    });

    expect(validHistory.canClaimHistoricalLow).toBe(true);
    expect(validHistory.observedMinPrice).toBe(110);
    expect(validHistory.observationSpanDays).toBe(10);
  });
});

describe("Fase 4 — Pontuação explicável (0–100) e alertas inteligentes", () => {
  it("9. Calcula pontuação explicável sem inventar comissão e limita ofertas vencidas/esgotadas", () => {
    const now = new Date("2026-11-28T12:00:00Z").getTime();
    const goodPrice = analyzePriceHistory({
      currentPrice: 100,
      sourcePreviousPrice: 180,
      historyPoints: [
        { price: 160, recordedAt: "2026-11-18T10:00:00Z" },
        { price: 155, recordedAt: "2026-11-20T10:00:00Z" },
        { price: 150, recordedAt: "2026-11-22T10:00:00Z" },
        { price: 140, recordedAt: "2026-11-25T10:00:00Z" },
        { price: 100, recordedAt: "2026-11-28T10:00:00Z" },
      ],
      dataFetchedAt: "2026-11-28T11:00:00Z",
      nowMs: now,
    });

    const excellent = calculateOfferScore({
      title: "Fone Bluetooth ANC com Estojo de Recarga",
      category: "Tecnologia",
      imageUrl: "https://cdn.example.com/fone.jpg",
      affiliateUrl: "https://s.shopee.com.br/abc",
      sourceType: "official_api",
      availability: "in_stock",
      hasActiveCoupon: true,
      commissionRate: null,
      priceComparison: goodPrice,
      settings: DEFAULT_RADAR_SETTINGS,
    });

    expect(excellent.totalScore).toBeGreaterThanOrEqual(80);
    expect(excellent.classification).toBe("excellent");
    expect(excellent.factors).toHaveLength(9);
    const commFactor = excellent.factors.find((f) => f.key === "affiliate_commission");
    expect(commFactor?.points).toBe(0);
    expect(commFactor?.explanation).toContain("não informada");

    // Oferta esgotada deve ficar com nota baixa (cap <= 25)
    const outOfStock = calculateOfferScore({
      title: "Produto Esgotado",
      category: "Tecnologia",
      imageUrl: null,
      affiliateUrl: null,
      sourceType: "official_api",
      availability: "out_of_stock",
      hasActiveCoupon: false,
      commissionRate: null,
      priceComparison: goodPrice,
    });
    expect(outOfStock.totalScore).toBeLessThanOrEqual(25);
    expect(outOfStock.classification).toBe("weak");
  });

  it("10. Dispara alertas de queda de preço, cupom, nota alta e expiração próxima", () => {
    const now = new Date("2026-11-28T12:00:00Z").getTime();
    const alerts = evaluateRadarAlertTriggers({
      offerTitle: "Cafeteira Expresso",
      marketplaceSlug: "shopee",
      category: "Eletrodomésticos",
      currentPrice: 299.9,
      discountPercent: 35,
      totalScore: 86,
      hasActiveCoupon: true,
      couponCode: "CAFE15",
      expiresAt: new Date(now + 6 * 60 * 60 * 1000).toISOString(),
      settings: DEFAULT_RADAR_SETTINGS,
      nowMs: now,
    });

    const types = alerts.map((a) => a.alertType);
    expect(types).toContain("price_drop");
    expect(types).toContain("coupon_found");
    expect(types).toContain("high_score");
    expect(types).toContain("expiring_soon");
  });
});
