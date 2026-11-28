import type {
  AffiliateCommissionRow,
  AffiliateSaleRow,
  AnalyticsPeriodKey,
  ChannelFormatKey,
  ChannelInsightRow,
  RecommendationType,
} from "@/types/analytics";

export interface PeriodRange {
  key: AnalyticsPeriodKey;
  label: string;
  startIso: string;
  endIso: string;
  startDate: string;
  endDate: string;
}

function toSaoPauloDateStr(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export function resolvePeriodRange(
  key: AnalyticsPeriodKey,
  customStart?: string | null,
  customEnd?: string | null,
  nowDate = new Date()
): PeriodRange {
  const todayStr = toSaoPauloDateStr(nowDate);
  const [yStr, mStr, dStr] = todayStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);

  const makeDateStr = (year: number, monthIndex0: number, day: number) => {
    const dt = new Date(Date.UTC(year, monthIndex0, day, 12, 0, 0));
    return dt.toISOString().slice(0, 10);
  };

  let startDate = todayStr;
  let endDate = todayStr;
  let label = "Hoje";

  if (key === "last_7d") {
    startDate = makeDateStr(y, m - 1, d - 6);
    label = "Últimos 7 dias";
  } else if (key === "last_30d") {
    startDate = makeDateStr(y, m - 1, d - 29);
    label = "Últimos 30 dias";
  } else if (key === "this_month") {
    startDate = makeDateStr(y, m - 1, 1);
    label = "Este mês";
  } else if (key === "last_month") {
    startDate = makeDateStr(y, m - 2, 1);
    endDate = makeDateStr(y, m - 1, 0);
    label = "Mês anterior";
  } else if (key === "custom" && customStart && customEnd) {
    startDate = customStart <= customEnd ? customStart : customEnd;
    endDate = customStart <= customEnd ? customEnd : customStart;
    label = `Período ${startDate} a ${endDate}`;
  }

  return {
    key,
    label,
    startDate,
    endDate,
    startIso: `${startDate}T00:00:00.000-03:00`,
    endIso: `${endDate}T23:59:59.999-03:00`,
  };
}

export const MARKETPLACE_METRIC_DEFINITIONS: Record<
  "mercadolivre" | "shopee" | "amazon",
  {
    name: string;
    attributionWindow: string;
    commissionBasis: string;
    clickSource: string;
    compatibilityNote: string;
  }
> = {
  mercadolivre: {
    name: "Mercado Livre",
    attributionWindow: "Janela definida pelo Programa de Afiliados ML (atribuição por sessão/clique).",
    commissionBasis: "Comissão confirmada após conclusão da compra e prazo de devolução.",
    clickSource: "Relatório oficial do Portal do Afiliado + eventos autorizados sem alterar parâmetros.",
    compatibilityNote:
      "Pedidos cancelados ou devolvidos são estornados no fechamento; não confundir comissão estimada com paga.",
  },
  shopee: {
    name: "Shopee",
    attributionWindow: "Janela de atribuição oficial Shopee Affiliate (varia para comprador novo vs. recorrente).",
    commissionBasis: "Comissão estimada na criação do pedido; aprovada somente após entrega confirmada.",
    clickSource: "Shopee Affiliate Open API / relatório oficial CSV/XLSX.",
    compatibilityNote:
      "A Shopee diferencia comissão padrão da plataforma e comissão extra de vendedor; concilie sempre com o status aprovado/pago.",
  },
  amazon: {
    name: "Amazon",
    attributionWindow: "Cookie de 24h (ou adição ao carrinho dentro de 24h com compra concluída).",
    commissionBasis: "Comissão calculada somente sobre pedidos efetivamente enviados (shipped), nunca na criação.",
    clickSource: "Exclusivamente relatórios oficiais do Amazon Associados (proibido redirecionador/cloaking).",
    compatibilityNote:
      "Métricas da Amazon consideram itens enviados (shipped items), o que difere de pedidos criados na Shopee/ML.",
  },
};

export interface ExecutiveKpis {
  productsPromoted: number;
  publicationsCompleted: number;
  totalClicks: number;
  attributedSalesCount: number;
  attributedSalesAmount: number;
  estimatedCommissions: number;
  pendingCommissions: number;
  approvedCommissions: number;
  paidCommissions: number;
  cancelledCommissions: number;
  conversionRate: number | null;
  averageTicket: number | null;
}

export function computeExecutiveKpis(params: {
  productsPromoted: number;
  publicationsCompleted: number;
  totalClicks: number;
  sales: AffiliateSaleRow[];
  commissions: AffiliateCommissionRow[];
}): ExecutiveKpis {
  const validSales = params.sales.filter(
    (s) => s.sale_status !== "cancelled" && s.sale_status !== "refunded"
  );
  const attributedSalesCount = validSales.length;
  const attributedSalesAmount = Number(
    validSales.reduce((sum, s) => sum + Number(s.order_amount ?? 0), 0).toFixed(2)
  );

  const sumByStatus = (status: AffiliateCommissionRow["status"]) =>
    Number(
      params.commissions
        .filter((c) => c.status === status)
        .reduce((sum, c) => sum + Number(c.commission_amount ?? 0), 0)
        .toFixed(2)
    );

  const estimatedCommissions = sumByStatus("estimated");
  const pendingCommissions = sumByStatus("pending");
  const approvedCommissions = sumByStatus("approved");
  const paidCommissions = sumByStatus("paid");
  const cancelledCommissions = sumByStatus("cancelled");

  const conversionRate =
    params.totalClicks > 0 && attributedSalesCount > 0
      ? Number(((attributedSalesCount / params.totalClicks) * 100).toFixed(2))
      : null;

  const averageTicket =
    attributedSalesCount > 0
      ? Number((attributedSalesAmount / attributedSalesCount).toFixed(2))
      : null;

  return {
    productsPromoted: params.productsPromoted,
    publicationsCompleted: params.publicationsCompleted,
    totalClicks: params.totalClicks,
    attributedSalesCount,
    attributedSalesAmount,
    estimatedCommissions,
    pendingCommissions,
    approvedCommissions,
    paidCommissions,
    cancelledCommissions,
    conversionRate,
    averageTicket,
  };
}

export interface TimeSeriesBucket {
  bucketKey: string;
  label: string;
  clicks: number;
  salesCount: number;
  salesAmount: number;
  commissionAmount: number;
}

export function buildEvolutionSeries(params: {
  granularity: "daily" | "weekly" | "monthly";
  clicksByDate: Array<{ date: string; count: number }>;
  sales: AffiliateSaleRow[];
  commissions: AffiliateCommissionRow[];
}): TimeSeriesBucket[] {
  const map = new Map<string, TimeSeriesBucket>();

  const toBucket = (iso: string): { key: string; label: string } => {
    const day = iso.slice(0, 10);
    if (params.granularity === "monthly") {
      const ym = day.slice(0, 7);
      return { key: ym, label: `${ym.slice(5, 7)}/${ym.slice(0, 4)}` };
    }
    if (params.granularity === "weekly") {
      const dt = new Date(`${day}T12:00:00Z`);
      const dayOfWeek = dt.getUTCDay();
      const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
      dt.setUTCDate(dt.getUTCDate() + mondayOffset);
      const wk = dt.toISOString().slice(0, 10);
      return { key: wk, label: `Sem ${wk.slice(8, 10)}/${wk.slice(5, 7)}` };
    }
    return { key: day, label: `${day.slice(8, 10)}/${day.slice(5, 7)}` };
  };

  const ensure = (iso: string) => {
    const { key, label } = toBucket(iso);
    let item = map.get(key);
    if (!item) {
      item = { bucketKey: key, label, clicks: 0, salesCount: 0, salesAmount: 0, commissionAmount: 0 };
      map.set(key, item);
    }
    return item;
  };

  for (const c of params.clicksByDate) {
    ensure(c.date).clicks += c.count;
  }
  for (const s of params.sales) {
    if (s.sale_status === "cancelled" || s.sale_status === "refunded") continue;
    const b = ensure(s.sale_date);
    b.salesCount += 1;
    b.salesAmount = Number((b.salesAmount + Number(s.order_amount ?? 0)).toFixed(2));
  }
  for (const cm of params.commissions) {
    if (cm.status === "cancelled") continue;
    const b = ensure(cm.sale_date);
    b.commissionAmount = Number(
      (b.commissionAmount + Number(cm.commission_amount ?? 0)).toFixed(2)
    );
  }

  return Array.from(map.values()).sort((a, b) => a.bucketKey.localeCompare(b.bucketKey));
}

export interface CommissionProjection {
  available: boolean;
  projectedMonthlyUsdOrBrl: number | null;
  dailyAverage: number | null;
  basedOnDays: number;
  disclaimer: string;
}

/**
 * Projeção financeira baseada exclusivamente em histórico real de comissões
 * aprovadas/pagas/pendentes (nunca canceladas). Sempre sinalizada como estimativa.
 */
export function computeCommissionProjection(
  commissions: AffiliateCommissionRow[]
): CommissionProjection {
  const valid = commissions.filter((c) => c.status !== "cancelled");
  const distinctDays = new Set(valid.map((c) => c.sale_date.slice(0, 10)));

  if (valid.length < 3 || distinctDays.size < 3) {
    return {
      available: false,
      projectedMonthlyUsdOrBrl: null,
      dailyAverage: null,
      basedOnDays: distinctDays.size,
      disclaimer:
        "Histórico insuficiente (mínimo de 3 dias distintos com registros reais) para calcular projeção mensal.",
    };
  }

  const sortedDates = Array.from(distinctDays).sort();
  const first = new Date(`${sortedDates[0]}T12:00:00Z`).getTime();
  const last = new Date(`${sortedDates[sortedDates.length - 1]}T12:00:00Z`).getTime();
  const spanDays = Math.max(distinctDays.size, Math.floor((last - first) / (1000 * 60 * 60 * 24)) + 1);

  const total = valid.reduce((sum, c) => sum + Number(c.commission_amount ?? 0), 0);
  const dailyAverage = Number((total / spanDays).toFixed(2));
  const projectedMonthly = Number((dailyAverage * 30).toFixed(2));

  return {
    available: true,
    projectedMonthlyUsdOrBrl: projectedMonthly,
    dailyAverage,
    basedOnDays: spanDays,
    disclaimer: `Estimativa estatística baseada em ${spanDays} dias de histórico real (média R$ ${dailyAverage.toFixed(
      2
    )}/dia). Valor projetado NÃO garantido — depende de aprovações e vendas futuras.`,
  };
}

export interface RecommendationCandidate {
  recommendation_type: RecommendationType;
  title: string;
  description: string;
  suggested_action: string;
  priority: "low" | "normal" | "high";
  product_id?: string | null;
  marketplace_id?: string | null;
  supporting_metrics: Record<string, unknown>;
}

export function generateDeterministicRecommendations(params: {
  products: Array<{
    id: string;
    title: string;
    status: string;
    marketplace_id: string;
    clicks: number;
    salesCount: number;
    commissionTotal: number;
    lastSyncedAt: string;
  }>;
  expiredOffers: Array<{ id: string; title: string; marketplace_id: string }>;
  priceDropOffers: Array<{ id: string; title: string; discount: number; marketplace_id: string }>;
  marketplaceTotals: Array<{ id: string; name: string; approvedCommission: number; salesCount: number }>;
  channelInsights: ChannelInsightRow[];
  nowMs?: number;
}): RecommendationCandidate[] {
  const now = params.nowMs ?? Date.now();
  const recs: RecommendationCandidate[] = [];

  // 1. Divulgar novamente produto com bom desempenho (somente se ativo e atualizado <= 7 dias)
  const winners = params.products
    .filter((p) => {
      const ageDays = (now - new Date(p.lastSyncedAt).getTime()) / (1000 * 60 * 60 * 24);
      return p.status === "active" && ageDays <= 7 && (p.salesCount > 0 || p.clicks >= 10);
    })
    .sort((a, b) => b.commissionTotal - a.commissionTotal || b.clicks - a.clicks)
    .slice(0, 2);

  for (const w of winners) {
    recs.push({
      recommendation_type: "republish_winner",
      title: `Redivulgar produto com bom resultado: ${w.title}`,
      description: `Produto ativo e atualizado com ${w.clicks} clique(s), ${w.salesCount} venda(s) atribuída(s) e R$ ${w.commissionTotal.toFixed(2)} em comissão.`,
      suggested_action: "Criar nova variação de arte/legenda no Estúdio e enviar para Aprovações.",
      priority: "high",
      product_id: w.id,
      marketplace_id: w.marketplace_id,
      supporting_metrics: {
        clicks: w.clicks,
        sales_count: w.salesCount,
        commission_total: w.commissionTotal,
      },
    });
  }

  // 2. Produtos com muitos cliques e 0 vendas atribuídas -> reavaliar campanha/oferta
  const highClickNoSale = params.products.find((p) => p.clicks >= 15 && p.salesCount === 0);
  if (highClickNoSale) {
    recs.push({
      recommendation_type: "review_low_campaign",
      title: `Cliques sem venda atribuída: ${highClickNoSale.title}`,
      description: `Recebeu ${highClickNoSale.clicks} cliques registrados sem vendas atribuídas no período. Verifique se o preço mudou, se há estoque ou se o link de afiliado está íntegro.`,
      suggested_action: "Revalidar preço/estoque no marketplace e revisar CTA antes de redivulgar.",
      priority: "high",
      product_id: highClickNoSale.id,
      marketplace_id: highClickNoSale.marketplace_id,
      supporting_metrics: { clicks: highClickNoSale.clicks, sales_count: 0 },
    });
  }

  // 3. Substituir oferta vencida
  const expired = params.expiredOffers[0];
  if (expired) {
    recs.push({
      recommendation_type: "replace_expired",
      title: `Substituir oferta vencida: ${expired.title}`,
      description: "Uma oferta vencida foi detectada no Radar e não deve ser divulgada como ativa.",
      suggested_action: "Selecionar alternativa ativa na mesma categoria no Radar de ofertas.",
      priority: "normal",
      marketplace_id: expired.marketplace_id,
      supporting_metrics: { expired_offer_id: expired.id },
    });
  }

  // 4. Monitorar queda de preço detectada
  const drop = params.priceDropOffers[0];
  if (drop) {
    recs.push({
      recommendation_type: "monitor_price_drop",
      title: `Acompanhar queda de ${drop.discount}% em ${drop.title}`,
      description: `Oferta com desconto comprovado de ${drop.discount}% encontrada no Radar.`,
      suggested_action: "Avaliar no Radar e converter em achadinho para revisão humana.",
      priority: "high",
      marketplace_id: drop.marketplace_id,
      supporting_metrics: { discount_percent: drop.discount },
    });
  }

  // 5. Priorizar marketplace com melhor resultado comprovado
  const sortedMkts = [...params.marketplaceTotals]
    .filter((m) => m.salesCount > 0 || m.approvedCommission > 0)
    .sort((a, b) => b.approvedCommission - a.approvedCommission);
  if (sortedMkts.length >= 2 && sortedMkts[0]) {
    recs.push({
      recommendation_type: "prioritize_marketplace",
      title: `Priorizar ${sortedMkts[0].name} nas próximas divulgações`,
      description: `${sortedMkts[0].name} lidera com ${sortedMkts[0].salesCount} venda(s) atribuída(s) e R$ ${sortedMkts[0].approvedCommission.toFixed(2)} em comissão aprovada/paga.`,
      suggested_action: "Aumentar frequência de curadoria neste marketplace no Radar.",
      priority: "normal",
      marketplace_id: sortedMkts[0].id,
      supporting_metrics: {
        sales_count: sortedMkts[0].salesCount,
        approved_commission: sortedMkts[0].approvedCommission,
      },
    });
  }

  // 6. Testar novo formato se apenas 1 formato tem métricas registradas
  const usedFormats = new Set<ChannelFormatKey>(params.channelInsights.map((i) => i.format_key));
  if (usedFormats.size === 1) {
    recs.push({
      recommendation_type: "test_format",
      title: "Testar novos formatos de conteúdo (Feed, Stories, Reels e Status)",
      description:
        "Apenas um formato de canal possui métricas registradas até agora. Diversificar formatos ajuda a identificar onde sua audiência converte melhor.",
      suggested_action: "Gerar uma arte de Stories ou Status no Estúdio e acompanhar os resultados.",
      priority: "low",
      supporting_metrics: { formats_with_data: Array.from(usedFormats) },
    });
  }

  return recs;
}
