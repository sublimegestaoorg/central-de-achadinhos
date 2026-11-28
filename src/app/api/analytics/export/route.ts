import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { computeExecutiveKpis, resolvePeriodRange } from "@/lib/analytics/metrics";
import { buildCsvString, buildExecutivePdfBuffer } from "@/lib/analytics/exporters";
import { buildXlsxWorkbookBuffer } from "@/lib/analytics/xlsx.server";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import type {
  AffiliateCommissionRow,
  AffiliateSaleRow,
  AnalyticsPeriodKey,
} from "@/types/analytics";

export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "Supabase não configurado." }, { status: 503 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "Não autenticado." }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const reportType = searchParams.get("type") || "financial";
  const format = (searchParams.get("format") || "csv").toLowerCase();
  const periodKey = (searchParams.get("period") || "last_30d") as AnalyticsPeriodKey;
  const customStart = searchParams.get("start");
  const customEnd = searchParams.get("end");

  const range = resolvePeriodRange(periodKey, customStart, customEnd);

  const [marketplacesRes, salesRes, commsRes, productsRes, pubsRes, linksRes] = await Promise.all([
    supabase.from("marketplaces").select("id, name, slug").eq("user_id", user.id),
    supabase
      .from("affiliate_sales")
      .select("*")
      .eq("user_id", user.id)
      .gte("sale_date", range.startIso)
      .lte("sale_date", range.endIso)
      .order("sale_date", { ascending: false }),
    supabase
      .from("affiliate_commissions")
      .select("*")
      .eq("user_id", user.id)
      .gte("sale_date", range.startIso)
      .lte("sale_date", range.endIso)
      .order("sale_date", { ascending: false }),
    supabase.from("products").select("id, title, marketplace_id").eq("user_id", user.id),
    supabase
      .from("publication_jobs")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "published")
      .gte("published_at", range.startIso)
      .lte("published_at", range.endIso),
    supabase.from("affiliate_links").select("clicks_count").eq("user_id", user.id),
  ]);

  const mktMap = new Map(
    (marketplacesRes.data ?? []).map((m) => [m.id, m.name as string])
  );
  const sales = (salesRes.data ?? []) as AffiliateSaleRow[];
  const commissions = (commsRes.data ?? []) as AffiliateCommissionRow[];
  const totalClicks = (linksRes.data ?? []).reduce(
    (sum, l) => sum + Number(l.clicks_count ?? 0),
    0
  );

  const kpis = computeExecutiveKpis({
    productsPromoted: productsRes.data?.length ?? 0,
    publicationsCompleted: pubsRes.data?.length ?? 0,
    totalClicks,
    sales,
    commissions,
  });

  const headers = [
    "Data",
    "Marketplace",
    "Produto",
    "Valor Venda (BRL)",
    "Comissao (BRL)",
    "Situacao",
    "Origem",
  ];
  const rows = commissions.map((c) => [
    c.sale_date.slice(0, 10),
    mktMap.get(c.marketplace_id) ?? "Marketplace",
    c.product_title_snapshot ?? "Produto",
    Number(c.sale_amount).toFixed(2),
    Number(c.commission_amount).toFixed(2),
    c.status,
    c.data_origin,
  ]);

  const fileBase = `central-achadinhos-${reportType}-${range.startDate}-a-${range.endDate}`;

  if (format === "xlsx") {
    const buffer = await buildXlsxWorkbookBuffer({
      sheets: [
        {
          name: "Resumo Executivo",
          headers: ["Indicador", "Valor"],
          rows: [
            ["Periodo", `${range.label} (${range.startDate} a ${range.endDate})`],
            ["Produtos cadastrados", kpis.productsPromoted],
            ["Publicacoes realizadas", kpis.publicationsCompleted],
            ["Cliques registrados", kpis.totalClicks],
            ["Vendas atribuidas", kpis.attributedSalesCount],
            ["Valor total vendido (BRL)", kpis.attributedSalesAmount],
            ["Comissoes estimadas (BRL)", kpis.estimatedCommissions],
            ["Comissoes aprovadas (BRL)", kpis.approvedCommissions],
            ["Comissoes pagas (BRL)", kpis.paidCommissions],
          ],
        },
        {
          name: "Detalhamento",
          headers,
          rows,
        },
      ],
    });

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileBase}.xlsx"`,
      },
    });
  }

  if (format === "pdf") {
    const pdfBuffer = buildExecutivePdfBuffer({
      title: `Central de Achadinhos - Relatorio (${reportType.toUpperCase()})`,
      subtitle: `Periodo: ${range.label} (${range.startDate} a ${range.endDate})`,
      generatedAt: formatSaoPauloDateTime(new Date().toISOString()),
      summaryLines: [
        `Produtos: ${kpis.productsPromoted} | Publicacoes: ${kpis.publicationsCompleted} | Cliques: ${kpis.totalClicks}`,
        `Vendas atribuidas: ${kpis.attributedSalesCount} | Valor vendido: R$ ${kpis.attributedSalesAmount.toFixed(2)}`,
        `Comissoes -> Estimadas: R$ ${kpis.estimatedCommissions.toFixed(2)} | Aprovadas: R$ ${kpis.approvedCommissions.toFixed(2)} | Pagas: R$ ${kpis.paidCommissions.toFixed(2)}`,
        `Conversao: ${kpis.conversionRate !== null ? `${kpis.conversionRate}%` : "Dados insuficientes"} | Ticket medio: ${kpis.averageTicket !== null ? `R$ ${kpis.averageTicket.toFixed(2)}` : "Dados insuficientes"}`,
      ],
      tableHeaders: headers,
      tableRows: rows.length > 0 ? rows : [["Sem registros financeiros no periodo selecionado."]],
      footnote:
        "Nota: Comissoes estimadas nao representam valores recebidos. Dados refletem exclusivamente registros reais.",
    });

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${fileBase}.pdf"`,
      },
    });
  }

  const csv = buildCsvString(headers, rows);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileBase}.csv"`,
    },
  });
}
