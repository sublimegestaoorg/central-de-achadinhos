import { describe, expect, it } from "vitest";
import {
  buildEvolutionSeries,
  computeCommissionProjection,
  computeExecutiveKpis,
  generateDeterministicRecommendations,
  resolvePeriodRange,
} from "@/lib/analytics/metrics";
import { getClickTrackingPolicy } from "@/lib/analytics/click-policy";
import {
  autoDetectColumnMapping,
  detectMarketplaceFromHeaders,
  normalizeImportedRows,
  parseCsvText,
  parseMonetaryValue,
  parseReportDateToIso,
} from "@/lib/analytics/report-parser";
import { buildCsvString, buildExecutivePdfBuffer } from "@/lib/analytics/exporters";
import type { AffiliateCommissionRow, AffiliateSaleRow } from "@/types/analytics";

describe("Fase 5 — Dashboard Executivo, períodos e projeção financeira", () => {
  it("1. Dashboard sem dados retorna zeros reais e null para taxa de conversão / ticket médio", () => {
    const empty = computeExecutiveKpis({
      productsPromoted: 0,
      publicationsCompleted: 0,
      totalClicks: 0,
      sales: [],
      commissions: [],
    });

    expect(empty.attributedSalesCount).toBe(0);
    expect(empty.paidCommissions).toBe(0);
    expect(empty.conversionRate).toBeNull();
    expect(empty.averageTicket).toBeNull();
  });

  it("2 e 3. Calcula KPIs reais separando comissões estimadas, aprovadas, pagas e canceladas + períodos", () => {
    const sales: AffiliateSaleRow[] = [
      {
        id: "s1",
        marketplace_id: "m1",
        product_id: "p1",
        affiliate_link_id: null,
        publication_job_id: null,
        report_import_id: null,
        external_order_id: "ORD-1",
        row_fingerprint: "fp1",
        product_title_snapshot: "Fone",
        campaign_code: "ig-feed",
        quantity: 1,
        order_amount: 200,
        currency: "BRL",
        sale_status: "approved",
        sale_date: "2026-11-25T12:00:00Z",
        approved_date: "2026-11-26T12:00:00Z",
        data_origin: "csv_import",
        attribution_verified: true,
        created_at: "2026-11-25T12:00:00Z",
      },
      {
        id: "s2",
        marketplace_id: "m1",
        product_id: "p1",
        affiliate_link_id: null,
        publication_job_id: null,
        report_import_id: null,
        external_order_id: "ORD-2",
        row_fingerprint: "fp2",
        product_title_snapshot: "Cancelado",
        campaign_code: null,
        quantity: 1,
        order_amount: 500,
        currency: "BRL",
        sale_status: "cancelled",
        sale_date: "2026-11-26T12:00:00Z",
        approved_date: null,
        data_origin: "csv_import",
        attribution_verified: true,
        created_at: "2026-11-26T12:00:00Z",
      },
    ];

    const comms: AffiliateCommissionRow[] = [
      {
        id: "c1",
        marketplace_id: "m1",
        affiliate_sale_id: "s1",
        product_id: "p1",
        report_import_id: null,
        row_fingerprint: "fp1",
        product_title_snapshot: "Fone",
        sale_amount: 200,
        commission_amount: 20,
        commission_rate: 10,
        currency: "BRL",
        status: "paid",
        sale_date: "2026-11-25T12:00:00Z",
        approval_date: "2026-11-26T12:00:00Z",
        payment_date: "2026-11-27T12:00:00Z",
        payment_reference: null,
        data_origin: "csv_import",
        notes: null,
        created_at: "2026-11-25T12:00:00Z",
      },
      {
        id: "c2",
        marketplace_id: "m1",
        affiliate_sale_id: "s2",
        product_id: "p1",
        report_import_id: null,
        row_fingerprint: "fp2",
        product_title_snapshot: "Cancelado",
        sale_amount: 500,
        commission_amount: 50,
        commission_rate: 10,
        currency: "BRL",
        status: "cancelled",
        sale_date: "2026-11-26T12:00:00Z",
        approval_date: null,
        payment_date: null,
        payment_reference: null,
        data_origin: "csv_import",
        notes: null,
        created_at: "2026-11-26T12:00:00Z",
      },
    ];

    const kpis = computeExecutiveKpis({
      productsPromoted: 1,
      publicationsCompleted: 2,
      totalClicks: 50,
      sales,
      commissions: comms,
    });

    expect(kpis.attributedSalesCount).toBe(1);
    expect(kpis.attributedSalesAmount).toBe(200);
    expect(kpis.paidCommissions).toBe(20);
    expect(kpis.cancelledCommissions).toBe(50);
    expect(kpis.estimatedCommissions).toBe(0);
    expect(kpis.conversionRate).toBe(2);
    expect(kpis.averageTicket).toBe(200);

    const range = resolvePeriodRange("last_7d", null, null, new Date("2026-11-28T15:00:00Z"));
    expect(range.startDate).toBe("2026-11-22");
    expect(range.endDate).toBe("2026-11-28");

    const series = buildEvolutionSeries({
      granularity: "daily",
      clicksByDate: [{ date: "2026-11-25T10:00:00Z", count: 50 }],
      sales,
      commissions: comms,
    });
    expect(series).toHaveLength(1);
    expect(series[0]?.commissionAmount).toBe(20);

    // Projeção deve recusar histórico com < 3 dias
    const proj = computeCommissionProjection(comms);
    expect(proj.available).toBe(false);
  });
});

describe("Fase 5 — Importação CSV, detecção de duplicidades, políticas e exportação", () => {
  it("7 e 9. Faz parsing de CSV PT-BR com ';', detecta marketplace e gera fingerprint determinístico", () => {
    const csv =
      "Order ID;Produto;Data;Valor Venda;Comissao;Status;Sub_id\r\n" +
      "SHP-991;Air Fryer 5L;25/11/2026;R$ 299,90;R$ 29,99;Aprovado;ig-stories\r\n" +
      "SHP-991;Air Fryer 5L;25/11/2026;R$ 299,90;R$ 29,99;Aprovado;ig-stories";

    const parsed = parseCsvText(csv);
    expect(parsed.headers).toHaveLength(7);
    expect(detectMarketplaceFromHeaders(parsed.headers)).toBe("shopee");

    const mapping = autoDetectColumnMapping(parsed.headers);
    const rows = normalizeImportedRows({
      marketplaceSlug: "shopee",
      rows: parsed.rows,
      mapping,
    });

    expect(rows).toHaveLength(2);
    expect(rows[0]?.valid).toBe(true);
    expect(rows[0]?.orderAmount).toBe(299.9);
    expect(rows[0]?.commissionAmount).toBe(29.99);
    expect(rows[0]?.commissionStatus).toBe("approved");
    // Mesmo fingerprint garante detecção de duplicidade!
    expect(rows[0]?.rowFingerprint).toBe(rows[1]?.rowFingerprint);
    expect(parseMonetaryValue("1.234,56")).toBe(1234.56);
    expect(parseReportDateToIso("25/11/2026")).toContain("2026-11-25");
  });

  it("5 e 11. Bloqueia redirecionador direto para Amazon e gera CSV e PDF válidos", () => {
    expect(getClickTrackingPolicy("amazon").directRedirectAllowed).toBe(false);
    expect(getClickTrackingPolicy("shopee").directRedirectAllowed).toBe(true);

    const csvOut = buildCsvString(["Produto", "Comissão"], [["Cafeteira", 19.9]]);
    expect(csvOut).toContain("Cafeteira,19.9");

    const pdfBuf = buildExecutivePdfBuffer({
      title: "Relatorio Financeiro",
      subtitle: "Periodo teste",
      generatedAt: "28/11/2026",
      summaryLines: ["Vendas: 1"],
      tableHeaders: ["Data", "Comissao"],
      tableRows: [["2026-11-28", "20.00"]],
      footnote: "Estimativas nao garantidas",
    });
    expect(pdfBuf.toString("utf8").startsWith("%PDF-1.4")).toBe(true);
    expect(pdfBuf.toString("utf8")).toContain("%%EOF");
  });

  it("13. Gera recomendações automáticas determinísticas sob aprovação humana", () => {
    const recs = generateDeterministicRecommendations({
      products: [
        {
          id: "p1",
          title: "Fone Top",
          status: "active",
          marketplace_id: "m1",
          clicks: 40,
          salesCount: 3,
          commissionTotal: 45,
          lastSyncedAt: new Date().toISOString(),
        },
        {
          id: "p2",
          title: "Cabo Sem Venda",
          status: "active",
          marketplace_id: "m1",
          clicks: 25,
          salesCount: 0,
          commissionTotal: 0,
          lastSyncedAt: new Date().toISOString(),
        },
      ],
      expiredOffers: [{ id: "o1", title: "Oferta Expirada", marketplace_id: "m1" }],
      priceDropOffers: [{ id: "o2", title: "TV 50", discount: 30, marketplace_id: "m1" }],
      marketplaceTotals: [],
      channelInsights: [],
    });

    const types = recs.map((r) => r.recommendation_type);
    expect(types).toContain("republish_winner");
    expect(types).toContain("review_low_campaign");
    expect(types).toContain("replace_expired");
    expect(types).toContain("monitor_price_drop");
  });
});
