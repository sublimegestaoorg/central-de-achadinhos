import "server-only";
import { estimateGeminiCostUsd } from "@/lib/ai/content-fields";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { OfferAiAnalysis, RadarAiBudgetSettings } from "@/types/radar";

export interface AiBudgetCheckResult {
  allowed: boolean;
  reason?: string;
  monthSpentUsd: number;
  todayCallsCount: number;
}

export async function checkUserAiBudget(
  userId: string,
  budget: RadarAiBudgetSettings
): Promise<AiBudgetCheckResult> {
  if (!budget.enabled) {
    return {
      allowed: false,
      reason: "Análise com IA está desativada nas configurações do Radar.",
      monthSpentUsd: 0,
      todayCallsCount: 0,
    };
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return {
      allowed: false,
      reason: "Supabase não configurado.",
      monthSpentUsd: 0,
      todayCallsCount: 0,
    };
  }

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

  const { data: logs } = await supabase
    .from("ai_usage_logs")
    .select("estimated_cost_usd, created_at, status")
    .eq("user_id", userId)
    .gte("created_at", monthStart)
    .eq("status", "success");

  const monthSpentUsd = (logs ?? []).reduce(
    (sum, row) => sum + Number(row.estimated_cost_usd ?? 0),
    0
  );
  const todayCallsCount = (logs ?? []).filter((row) => row.created_at >= dayStart).length;

  if (monthSpentUsd >= budget.monthly_limit_usd) {
    return {
      allowed: false,
      reason: `Orçamento mensal de IA atingido (US$ ${monthSpentUsd.toFixed(4)} / US$ ${budget.monthly_limit_usd.toFixed(2)}). Ajuste o limite nas configurações do Radar se desejar continuar.`,
      monthSpentUsd,
      todayCallsCount,
    };
  }

  if (todayCallsCount >= budget.daily_max_calls) {
    return {
      allowed: false,
      reason: `Limite diário de chamadas de IA atingido (${todayCallsCount} / ${budget.daily_max_calls}).`,
      monthSpentUsd,
      todayCallsCount,
    };
  }

  return { allowed: true, monthSpentUsd, todayCallsCount };
}

export interface AnalyzeOfferInput {
  title: string;
  description: string | null;
  category: string | null;
  marketplaceName: string;
  currentPrice: number | null;
  sourcePreviousPrice: number | null;
  observedMinPrice: number | null;
  observedPointsCount: number;
  discountPercent: number | null;
  couponCode: string | null;
  commissionRate: number | null;
  availability: string;
  totalScore: number;
  isStale: boolean;
  isExpired: boolean;
}

export async function analyzeOfferWithGemini(input: AnalyzeOfferInput): Promise<{
  ok: boolean;
  notConfigured?: boolean;
  error?: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  analysis?: OfferAiAnalysis;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  if (!apiKey) {
    return {
      ok: false,
      notConfigured: true,
      error:
        "GEMINI_API_KEY não configurada no backend (.env.local). Configure a chave oficial para usar a análise inteligente de ofertas.",
      model,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const facts = [
    `Produto: ${input.title}`,
    `Marketplace: ${input.marketplaceName}`,
    `Categoria: ${input.category || "Não informada"}`,
    `Descrição: ${input.description || "Não informada"}`,
    `Preço atual: ${input.currentPrice !== null ? `R$ ${input.currentPrice.toFixed(2)}` : "Não informado"}`,
    `Preço anterior informado pelo marketplace: ${input.sourcePreviousPrice !== null ? `R$ ${input.sourcePreviousPrice.toFixed(2)}` : "Não informado"}`,
    `Menor preço observado pelo sistema: ${input.observedMinPrice !== null ? `R$ ${input.observedMinPrice.toFixed(2)} (${input.observedPointsCount} coletas)` : "Sem histórico observado"}`,
    `Desconto comprovado: ${input.discountPercent !== null ? `${input.discountPercent}%` : "Nenhum comprovado"}`,
    `Cupom ativo: ${input.couponCode || "Nenhum"}`,
    `Comissão oficial informada: ${input.commissionRate !== null ? `${input.commissionRate}%` : "Não informada"}`,
    `Disponibilidade: ${input.availability}`,
    `Pontuação atual do Radar: ${input.totalScore}/100`,
    `Dados desatualizados (>24h): ${input.isStale ? "SIM" : "NÃO"}`,
    `Oferta vencida: ${input.isExpired ? "SIM" : "NÃO"}`,
  ].join("\n");

  const systemInstruction = `Você é um analista de curadoria de ofertas para a Central de Achadinhos (Brasil).
REGRAS ESTRITAS:
1. Trabalhe EXCLUSIVAMENTE com os dados fornecidos. NUNCA invente preços, descontos, cupons, avaliações, vendas ou comissões.
2. Nunca afirme que é "menor preço histórico" se houver menos de 5 coletas observadas pelo sistema.
3. Sinalize claramente inconsistências (dados desatualizados, oferta vencida, falta de preço/estoque, desconto sem histórico).
4. Responda em português do Brasil no JSON estruturado solicitado.`;

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [
          {
            role: "user",
            parts: [
              {
                text: `Analise esta oferta com rigor factual e decida se merece divulgação:\n\n${facts}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              recommend_publish: { type: "BOOLEAN" },
              summary: { type: "STRING" },
              why_attention: { type: "STRING" },
              inconsistencies: { type: "ARRAY", items: { type: "STRING" } },
              suggested_title: { type: "STRING" },
              commercial_arguments: { type: "ARRAY", items: { type: "STRING" } },
              category_assessment: { type: "STRING" },
            },
            required: [
              "recommend_publish",
              "summary",
              "why_attention",
              "inconsistencies",
              "suggested_title",
              "commercial_arguments",
              "category_assessment",
            ],
          },
        },
      }),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        error: `Gemini retornou HTTP ${res.status} na análise da oferta.`,
        model,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      };
    }

    const payload = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };

    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const inputTokens = payload.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = payload.usageMetadata?.candidatesTokenCount ?? 0;
    const estimatedCostUsd = estimateGeminiCostUsd(model, inputTokens, outputTokens);

    const parsed = JSON.parse(rawText) as Omit<OfferAiAnalysis, "analyzed_at" | "model">;
    return {
      ok: true,
      model,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
      analysis: {
        ...parsed,
        analyzed_at: new Date().toISOString(),
        model,
      },
    };
  } catch {
    return {
      ok: false,
      error: "Erro ao comunicar com a API do Gemini durante a análise da oferta.",
      model,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
  }
}
