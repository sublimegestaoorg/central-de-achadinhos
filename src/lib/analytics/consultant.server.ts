import "server-only";
import { estimateGeminiCostUsd } from "@/lib/ai/content-fields";

export interface ConsultantContextPayload {
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  kpis: Record<string, unknown>;
  marketplaces: Array<Record<string, unknown>>;
  topProducts: Array<Record<string, unknown>>;
  highClickZeroSalesProducts: Array<Record<string, unknown>>;
  channels: Array<Record<string, unknown>>;
  categories: Array<Record<string, unknown>>;
  radarOpportunities: Array<Record<string, unknown>>;
}

export interface ConsultantResponseData {
  answer_summary: string;
  key_findings: string[];
  recommended_actions: string[];
  limitations: string;
}

export async function runAiConsultant(params: {
  mode: "daily" | "weekly" | "monthly" | "qa";
  question?: string;
  context: ConsultantContextPayload;
}): Promise<{
  ok: boolean;
  notConfigured?: boolean;
  error?: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  data?: ConsultantResponseData;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";

  if (!apiKey) {
    return {
      ok: false,
      notConfigured: true,
      error:
        "GEMINI_API_KEY não configurada no backend (.env.local). Configure a chave oficial do Gemini para usar o Consultor Inteligente.",
      model,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  const systemInstruction = `Você é o CONSULTOR INTELIGENTE de gestão de afiliados da Central de Achadinhos (Brasil).
REGRAS INVIOLÁVEIS:
1. Trabalhe EXCLUSIVAMENTE com os números reais fornecidos no JSON abaixo. NUNCA invente vendas, cliques, comissões, horários ou atribuições.
2. Nunca trate comissão estimada como comissão recebida/paga.
3. Nunca afirme que uma publicação gerou uma venda sem atribuição comprovada nos dados.
4. Quando os dados estiverem vazios ou insuficientes (ex.: zero vendas ou poucos dias), declare claramente a limitação e explique quais dados o administrador deve importar ou registrar.
5. Cite sempre o período analisado e os números reais que sustentam cada conclusão.
6. A IA apenas recomenda; nunca executa publicações ou alterações automáticas sem aprovação humana.
7. Responda em português do Brasil no JSON estruturado solicitado.`;

  const promptTask =
    params.mode === "qa" && params.question?.trim()
      ? `Responda à pergunta do administrador: "${params.question.trim()}"`
      : `Gere um resumo executivo (${params.mode}) destacando: produtos com melhor desempenho, produtos com cliques sem venda, categorias/canais em destaque, comparação entre marketplaces, oportunidades para divulgação hoje e sugestões práticas de melhoria.`;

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
                text: `${promptTask}\n\nPERÍODO E DADOS REAIS:\n${JSON.stringify(params.context, null, 2)}`,
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: "application/json",
          responseSchema: {
            type: "OBJECT",
            properties: {
              answer_summary: { type: "STRING" },
              key_findings: { type: "ARRAY", items: { type: "STRING" } },
              recommended_actions: { type: "ARRAY", items: { type: "STRING" } },
              limitations: { type: "STRING" },
            },
            required: [
              "answer_summary",
              "key_findings",
              "recommended_actions",
              "limitations",
            ],
          },
        },
      }),
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        ok: false,
        error: `Erro na API do Gemini (HTTP ${res.status}).`,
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

    return {
      ok: true,
      model,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
      data: JSON.parse(rawText) as ConsultantResponseData,
    };
  } catch {
    return {
      ok: false,
      error: "Erro ao comunicar com o Gemini durante a consulta.",
      model,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
  }
}
