export interface ObservedPricePointInput {
  price: number;
  recordedAt: string;
}

export interface PriceComparisonSummary {
  currentPrice: number | null;
  sourcePreviousPrice: number | null;
  discountVsSourcePercent: number | null;
  observedPointsCount: number;
  observedMinPrice: number | null;
  observedMaxPrice: number | null;
  observedAvgPrice: number | null;
  dropVsObservedAvgPercent: number | null;
  observationSpanDays: number;
  canClaimHistoricalLow: boolean;
  historicalStatusNote: string;
  isStale: boolean;
  isExpired: boolean;
}

/**
 * Calcula percentual de desconto apenas quando ambos os preços são válidos,
 * positivos e comparáveis (anterior > atual).
 */
export function computeVerifiedDiscount(
  currentPrice: number | null | undefined,
  previousPrice: number | null | undefined
): number | null {
  if (
    currentPrice === null ||
    currentPrice === undefined ||
    previousPrice === null ||
    previousPrice === undefined ||
    !Number.isFinite(currentPrice) ||
    !Number.isFinite(previousPrice) ||
    currentPrice <= 0 ||
    previousPrice <= currentPrice
  ) {
    return null;
  }
  return Math.round(((previousPrice - currentPrice) / previousPrice) * 100);
}

/**
 * Diferencia explicitamente o preço anterior informado pelo marketplace do histórico
 * de preços efetivamente observado pelo sistema. Nunca afirma "menor preço histórico"
 * sem histórico suficiente (>= 5 pontos e >= 7 dias de observação).
 */
export function analyzePriceHistory(params: {
  currentPrice: number | null;
  sourcePreviousPrice: number | null;
  historyPoints: ObservedPricePointInput[];
  dataFetchedAt: string;
  expiresAt?: string | null;
  nowMs?: number;
}): PriceComparisonSummary {
  const now = params.nowMs ?? Date.now();
  const validPoints = params.historyPoints
    .filter((p) => Number.isFinite(p.price) && p.price > 0)
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

  const observedPointsCount = validPoints.length;
  const discountVsSourcePercent = computeVerifiedDiscount(
    params.currentPrice,
    params.sourcePreviousPrice
  );

  let observedMinPrice: number | null = null;
  let observedMaxPrice: number | null = null;
  let observedAvgPrice: number | null = null;
  let dropVsObservedAvgPercent: number | null = null;
  let observationSpanDays = 0;

  if (observedPointsCount > 0) {
    const prices = validPoints.map((p) => p.price);
    observedMinPrice = Math.min(...prices);
    observedMaxPrice = Math.max(...prices);
    observedAvgPrice = Number(
      (prices.reduce((sum, val) => sum + val, 0) / prices.length).toFixed(2)
    );

    const firstTs = new Date(validPoints[0]!.recordedAt).getTime();
    const lastTs = new Date(validPoints[validPoints.length - 1]!.recordedAt).getTime();
    if (Number.isFinite(firstTs) && Number.isFinite(lastTs) && lastTs > firstTs) {
      observationSpanDays = Math.floor((lastTs - firstTs) / (1000 * 60 * 60 * 24));
    }

    if (
      params.currentPrice !== null &&
      observedAvgPrice > params.currentPrice &&
      observedPointsCount >= 2
    ) {
      dropVsObservedAvgPercent = Math.round(
        ((observedAvgPrice - params.currentPrice) / observedAvgPrice) * 100
      );
    }
  }

  const canClaimHistoricalLow = Boolean(
    params.currentPrice !== null &&
      observedMinPrice !== null &&
      observedPointsCount >= 5 &&
      observationSpanDays >= 7 &&
      params.currentPrice <= observedMinPrice
  );

  let historicalStatusNote: string;
  if (observedPointsCount === 0) {
    historicalStatusNote =
      "Sem histórico observado pelo sistema ainda (não é possível comprovar menor preço histórico).";
  } else if (canClaimHistoricalLow) {
    historicalStatusNote = `Menor preço observado no histórico do sistema (${observedPointsCount} coletas em ${observationSpanDays} dias).`;
  } else if (observedPointsCount < 5 || observationSpanDays < 7) {
    historicalStatusNote = `Histórico ainda insuficiente (${observedPointsCount} coleta(s), ${observationSpanDays} dia(s)) para afirmar menor preço histórico.`;
  } else if (dropVsObservedAvgPercent && dropVsObservedAvgPercent >= 5) {
    historicalStatusNote = `${dropVsObservedAvgPercent}% abaixo da média observada pelo sistema (R$ ${observedAvgPrice?.toFixed(2).replace(".", ",")}).`;
  } else {
    historicalStatusNote = `Preço dentro da faixa observada pelo sistema (${observedPointsCount} coletas).`;
  }

  const fetchedMs = new Date(params.dataFetchedAt).getTime();
  const isStale = Number.isFinite(fetchedMs) ? now - fetchedMs > 24 * 60 * 60 * 1000 : false;
  const expiresMs = params.expiresAt ? new Date(params.expiresAt).getTime() : Number.NaN;
  const isExpired = Number.isFinite(expiresMs) ? expiresMs <= now : false;

  return {
    currentPrice: params.currentPrice,
    sourcePreviousPrice: params.sourcePreviousPrice,
    discountVsSourcePercent,
    observedPointsCount,
    observedMinPrice,
    observedMaxPrice,
    observedAvgPrice,
    dropVsObservedAvgPercent,
    observationSpanDays,
    canClaimHistoricalLow,
    historicalStatusNote,
    isStale,
    isExpired,
  };
}
