import {
  DEFAULT_RADAR_SETTINGS,
  type OfferAvailability,
  type OfferScoreClassification,
  type RadarAlertType,
  type RadarSettings,
  type RadarSourceType,
  type ScoreFactorBreakdown,
} from "@/types/database-radar-shim";
import type { PriceComparisonSummary } from "@/lib/radar/price-comparator";

export interface OfferScoreInput {
  title: string;
  category: string | null;
  imageUrl: string | null;
  affiliateUrl: string | null;
  sourceType: RadarSourceType;
  availability: OfferAvailability;
  hasActiveCoupon: boolean;
  commissionRate: number | null;
  priceComparison: PriceComparisonSummary;
  settings?: RadarSettings;
}

export interface ComputedOfferScore {
  totalScore: number;
  classification: OfferScoreClassification;
  classificationLabel: string;
  factors: ScoreFactorBreakdown[];
}

export const CLASSIFICATION_LABELS: Record<OfferScoreClassification, string> = {
  excellent: "Oportunidade excelente",
  good: "Boa oportunidade",
  regular: "Oportunidade regular",
  weak: "Oportunidade fraca",
};

/**
 * Normaliza pesos configurados pelo usuário para somarem 100 pontos.
 */
function normalizeWeights(weights: RadarSettings["scoring_weights"]): RadarSettings["scoring_weights"] {
  const sum = Object.values(weights).reduce((acc, v) => acc + Math.max(0, Number(v) || 0), 0);
  if (sum <= 0) return DEFAULT_RADAR_SETTINGS.scoring_weights;
  const factor = 100 / sum;
  return {
    discount_verified: Math.round(weights.discount_verified * factor),
    price_evolution: Math.round(weights.price_evolution * factor),
    source_reliability: Math.round(weights.source_reliability * factor),
    availability: Math.round(weights.availability * factor),
    coupon_available: Math.round(weights.coupon_available * factor),
    affiliate_commission: Math.round(weights.affiliate_commission * factor),
    category_relevance: Math.round(weights.category_relevance * factor),
    editorial_potential: Math.round(weights.editorial_potential * factor),
    freshness: Math.round(weights.freshness * factor),
  };
}

/**
 * Pontuação explicável de 0 a 100 baseada exclusivamente em sinais verificáveis.
 * Nunca inventa vendas, procura, comissões ou avaliações ausentes.
 */
export function calculateOfferScore(input: OfferScoreInput): ComputedOfferScore {
  const settings = input.settings ?? DEFAULT_RADAR_SETTINGS;
  const w = normalizeWeights(settings.scoring_weights);
  const pc = input.priceComparison;
  const factors: ScoreFactorBreakdown[] = [];

  // 1. Desconto comprovado
  const effectiveDiscount = Math.max(
    pc.discountVsSourcePercent ?? 0,
    pc.dropVsObservedAvgPercent ?? 0
  );
  let discountRatio = 0;
  let discountNote = "Sem desconto comprovado (preço anterior não informado ou igual ao atual).";
  if (effectiveDiscount >= 40) {
    discountRatio = 1;
    discountNote = `Desconto expressivo comprovado de ${effectiveDiscount}%.`;
  } else if (effectiveDiscount >= 25) {
    discountRatio = 0.8;
    discountNote = `Bom desconto comprovado de ${effectiveDiscount}%.`;
  } else if (effectiveDiscount >= 15) {
    discountRatio = 0.55;
    discountNote = `Desconto moderado comprovado de ${effectiveDiscount}%.`;
  } else if (effectiveDiscount > 0) {
    discountRatio = 0.25;
    discountNote = `Desconto leve de ${effectiveDiscount}%.`;
  }
  factors.push({
    key: "discount_verified",
    label: "Desconto comprovado",
    points: Math.round(w.discount_verified * discountRatio),
    maxPoints: w.discount_verified,
    explanation: discountNote,
  });

  // 2. Evolução do preço observado pelo sistema
  let evoRatio = 0.2;
  const evoNote = pc.historicalStatusNote;
  if (pc.canClaimHistoricalLow) {
    evoRatio = 1;
  } else if ((pc.dropVsObservedAvgPercent ?? 0) >= 15) {
    evoRatio = 0.85;
  } else if ((pc.dropVsObservedAvgPercent ?? 0) >= 5) {
    evoRatio = 0.6;
  } else if (pc.observedPointsCount === 0) {
    evoRatio = 0.15;
  }
  factors.push({
    key: "price_evolution",
    label: "Evolução do preço observado",
    points: Math.round(w.price_evolution * evoRatio),
    maxPoints: w.price_evolution,
    explanation: evoNote,
  });

  // 3. Confiabilidade da fonte
  const sourceMap: Record<RadarSourceType, { ratio: number; note: string }> = {
    official_api: { ratio: 1, note: "Dados recuperados via API oficial do marketplace." },
    authorized_feed: { ratio: 0.9, note: "Dados obtidos via feed autorizado do programa." },
    affiliate_portal: { ratio: 0.8, note: "Dados conferidos no portal oficial de afiliados." },
    manual: { ratio: 0.65, note: "Oportunidade cadastrada manualmente pelo administrador." },
  };
  const srcMeta = sourceMap[input.sourceType];
  factors.push({
    key: "source_reliability",
    label: "Confiabilidade da fonte",
    points: Math.round(w.source_reliability * srcMeta.ratio),
    maxPoints: w.source_reliability,
    explanation: srcMeta.note,
  });

  // 4. Disponibilidade do produto
  const availMap: Record<OfferAvailability, { ratio: number; note: string }> = {
    in_stock: { ratio: 1, note: "Disponibilidade confirmada em estoque." },
    low_stock: { ratio: 0.7, note: "Estoque reduzido informado pela fonte (atenção à validade)." },
    unknown: { ratio: 0.4, note: "Disponibilidade não informada pela fonte." },
    out_of_stock: { ratio: 0, note: "Produto esgotado — não recomendado para divulgação." },
  };
  const avMeta = availMap[input.availability];
  factors.push({
    key: "availability",
    label: "Disponibilidade",
    points: Math.round(w.availability * avMeta.ratio),
    maxPoints: w.availability,
    explanation: avMeta.note,
  });

  // 5. Cupom ativo válido
  factors.push({
    key: "coupon_available",
    label: "Cupom disponível",
    points: input.hasActiveCoupon ? w.coupon_available : 0,
    maxPoints: w.coupon_available,
    explanation: input.hasActiveCoupon
      ? "Cupom ativo vinculado à oferta."
      : "Nenhum cupom ativo informado.",
  });

  // 6. Comissão de afiliado (somente quando informada pela fonte oficial)
  let commRatio = 0;
  let commNote = "Comissão não informada pela fonte oficial (não estimada).";
  if (input.commissionRate !== null && Number.isFinite(input.commissionRate)) {
    if (input.commissionRate >= 10) commRatio = 1;
    else if (input.commissionRate >= 6) commRatio = 0.7;
    else if (input.commissionRate > 0) commRatio = 0.4;
    commNote = `Comissão oficial informada: ${input.commissionRate.toFixed(1)}%.`;
  }
  factors.push({
    key: "affiliate_commission",
    label: "Comissão de afiliado",
    points: Math.round(w.affiliate_commission * commRatio),
    maxPoints: w.affiliate_commission,
    explanation: commNote,
  });

  // 7. Relevância da categoria
  const priorityCats = settings.alerts.priority_categories.map((c) => c.toLowerCase());
  const isPriorityCat = Boolean(
    input.category &&
      priorityCats.some(
        (pcCat) =>
          input.category!.toLowerCase().includes(pcCat) ||
          pcCat.includes(input.category!.toLowerCase())
      )
  );
  factors.push({
    key: "category_relevance",
    label: "Relevância da categoria",
    points: isPriorityCat ? w.category_relevance : input.category ? Math.round(w.category_relevance * 0.5) : 0,
    maxPoints: w.category_relevance,
    explanation: isPriorityCat
      ? `Categoria "${input.category}" está entre as prioridades do perfil.`
      : input.category
        ? `Categoria "${input.category}" cadastrada (fora das prioridades principais).`
        : "Categoria não classificada.",
  });

  // 8. Potencial editorial para divulgação (completude real dos ativos)
  let editorialSignals = 0;
  if (input.title.trim().length >= 12) editorialSignals += 1;
  if (input.imageUrl) editorialSignals += 1;
  if (pc.currentPrice !== null) editorialSignals += 1;
  if (input.affiliateUrl) editorialSignals += 1;
  const editorialRatio = editorialSignals / 4;
  factors.push({
    key: "editorial_potential",
    label: "Prontidão para divulgação",
    points: Math.round(w.editorial_potential * editorialRatio),
    maxPoints: w.editorial_potential,
    explanation: `${editorialSignals}/4 elementos prontos (título claro, imagem, preço e link de afiliado).`,
  });

  // 9. Atualidade / validade da oferta
  let freshRatio = 1;
  let freshNote = "Dados atualizados nas últimas 24 horas.";
  if (pc.isExpired) {
    freshRatio = 0;
    freshNote = "Oferta vencida — não divulgar como ativa.";
  } else if (pc.isStale) {
    freshRatio = 0.25;
    freshNote = "Dados com mais de 24 horas — revalidar antes de divulgar.";
  }
  factors.push({
    key: "freshness",
    label: "Atualidade da informação",
    points: Math.round(w.freshness * freshRatio),
    maxPoints: w.freshness,
    explanation: freshNote,
  });

  let rawTotal = factors.reduce((sum, f) => sum + f.points, 0);
  if (input.availability === "out_of_stock" || pc.isExpired) {
    rawTotal = Math.min(rawTotal, 25);
  }
  const totalScore = Math.max(0, Math.min(100, Math.round(rawTotal)));

  const thresholds = settings.classification_thresholds;
  let classification: OfferScoreClassification = "weak";
  if (totalScore >= thresholds.excellent) classification = "excellent";
  else if (totalScore >= thresholds.good) classification = "good";
  else if (totalScore >= thresholds.regular) classification = "regular";

  return {
    totalScore,
    classification,
    classificationLabel: CLASSIFICATION_LABELS[classification],
    factors,
  };
}

export interface GeneratedAlertCandidate {
  alertType: RadarAlertType;
  severity: "info" | "high" | "urgent";
  title: string;
  message: string;
}

/**
 * Avalia quais alertas inteligentes devem ser gerados para uma oferta com base
 * nos critérios configurados pelo administrador.
 */
export function evaluateRadarAlertTriggers(params: {
  offerTitle: string;
  marketplaceSlug: string;
  category: string | null;
  currentPrice: number | null;
  discountPercent: number | null;
  totalScore: number;
  hasActiveCoupon: boolean;
  couponCode?: string | null;
  expiresAt?: string | null;
  settings?: RadarSettings;
  nowMs?: number;
}): GeneratedAlertCandidate[] {
  const settings = params.settings ?? DEFAULT_RADAR_SETTINGS;
  const alertCfg = settings.alerts;
  const alerts: GeneratedAlertCandidate[] = [];

  if (
    alertCfg.monitored_marketplaces.length > 0 &&
    !alertCfg.monitored_marketplaces.includes(params.marketplaceSlug)
  ) {
    return alerts;
  }

  if (
    params.currentPrice !== null &&
    alertCfg.min_price !== null &&
    params.currentPrice < alertCfg.min_price
  ) {
    return alerts;
  }

  if (
    params.currentPrice !== null &&
    alertCfg.max_price !== null &&
    params.currentPrice > alertCfg.max_price
  ) {
    return alerts;
  }

  if (
    params.discountPercent !== null &&
    params.discountPercent >= alertCfg.min_discount_percent
  ) {
    alerts.push({
      alertType: "price_drop",
      severity: params.discountPercent >= 35 ? "urgent" : "high",
      title: `Queda de ${params.discountPercent}% detectada`,
      message: `"${params.offerTitle}" atingiu ${params.discountPercent}% de desconto comprovado.`,
    });
  }

  if (params.hasActiveCoupon && params.couponCode) {
    alerts.push({
      alertType: "coupon_found",
      severity: "high",
      title: `Cupom ativo encontrado (${params.couponCode})`,
      message: `Cupom ${params.couponCode} vinculado à oferta "${params.offerTitle}".`,
    });
  }

  if (params.totalScore >= alertCfg.min_score) {
    alerts.push({
      alertType: "high_score",
      severity: params.totalScore >= settings.classification_thresholds.excellent ? "urgent" : "high",
      title: `Oferta com nota ${params.totalScore}/100`,
      message: `"${params.offerTitle}" atingiu a pontuação mínima configurada (${alertCfg.min_score}).`,
    });
  }

  if (params.expiresAt) {
    const now = params.nowMs ?? Date.now();
    const hoursLeft = (new Date(params.expiresAt).getTime() - now) / (1000 * 60 * 60);
    if (hoursLeft > 0 && hoursLeft <= 24) {
      alerts.push({
        alertType: "expiring_soon",
        severity: "urgent",
        title: "Oportunidade próxima de expirar",
        message: `"${params.offerTitle}" expira em aproximadamente ${Math.ceil(hoursLeft)} hora(s).`,
      });
    }
  }

  return alerts;
}
