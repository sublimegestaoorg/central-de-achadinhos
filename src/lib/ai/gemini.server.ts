import "server-only";
import {
  AI_CONTENT_FIELDS,
  buildFactualProductPromptData,
  estimateGeminiCostUsd,
  type ProductPromptContext,
} from "@/lib/ai/content-fields";
import { logEvent } from "@/lib/logger";
import type { AiContentFieldKey, ProductContentFields } from "@/types/database";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export interface GeminiGenerationResult<T> {
  ok: boolean;
  notConfigured?: boolean;
  error?: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  data?: T;
}

const SYSTEM_RULES = `Você é um redator especialista em marketing de afiliados brasileiro para a Central de Achadinhos.
REGRAS INVIOLÁVEIS DE CONFORMIDADE E VERACIDADE:
1. NUNCA invente preços, preços anteriores, descontos, cupons, avaliações, notas, número de vendas ou características não informadas nos dados do produto.
2. Se o preço não estiver marcado como CONFIRMADO, NÃO escreva nenhum valor monetário nem percentual de desconto; oriente a conferir o valor atualizado no link.
3. Se o cupom for NENHUM, NÃO mencione cupom.
4. Preserve INTEGRALMENTE o link de afiliado quando incluído na mensagem (especialmente no WhatsApp), sem encurtar, modificar ou remover parâmetros.
5. Identifique claramente o caráter publicitário / link de afiliado (#publi ou "Link de afiliado") e que preços e estoque podem mudar.
6. Escreva em português do Brasil natural, claro, profissional e sem spam exagerado.
7. Responda estritamente no formato JSON solicitado.`;

async function callGeminiJsonApi<T>(params: {
  prompt: string;
  responseSchema: Record<string, unknown>;
}): Promise<GeminiGenerationResult<T>> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

  if (!apiKey) {
    return {
      ok: false,
      notConfigured: true,
      error:
        "GEMINI_API_KEY não configurada no backend (.env.local). Configure a chave oficial do Google Gemini para gerar textos automaticamente ou preencha os campos manualmente.",
      model,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: SYSTEM_RULES }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: params.prompt }],
          },
        ],
        generationConfig: {
          temperature: 0.65,
          responseMimeType: "application/json",
          responseSchema: params.responseSchema,
        },
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      logEvent("error", "gemini_api_http_error", "Erro na chamada à API do Gemini", {
        status: response.status,
        model,
        snippet: errorText.slice(0, 200),
      });
      return {
        ok: false,
        error: `Erro na API do Gemini (HTTP ${response.status}). Verifique a chave GEMINI_API_KEY e o modelo configurado.`,
        model,
        inputTokens: 0,
        outputTokens: 0,
        estimatedCostUsd: 0,
      };
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
      };
    };

    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    const inputTokens = payload.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = payload.usageMetadata?.candidatesTokenCount ?? 0;
    const estimatedCostUsd = estimateGeminiCostUsd(model, inputTokens, outputTokens);

    if (!rawText) {
      return {
        ok: false,
        error: "O Gemini retornou uma resposta vazia. Tente gerar novamente.",
        model,
        inputTokens,
        outputTokens,
        estimatedCostUsd,
      };
    }

    const parsed = JSON.parse(rawText) as T;
    return {
      ok: true,
      model,
      inputTokens,
      outputTokens,
      estimatedCostUsd,
      data: parsed,
    };
  } catch (error) {
    logEvent("error", "gemini_api_exception", "Exceção ao gerar conteúdo com Gemini", {
      model,
      message: error instanceof Error ? error.message : "unknown",
    });
    return {
      ok: false,
      error: "Não foi possível comunicar com a API do Gemini. Tente novamente ou edite manualmente.",
      model,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
    };
  }
}

export async function generateFullContentPack(
  ctx: ProductPromptContext
): Promise<GeminiGenerationResult<ProductContentFields>> {
  const factualBlock = buildFactualProductPromptData(ctx);
  const prompt = `Gere os 9 conteúdos comerciais abaixo com base EXCLUSIVA nos dados verificados do produto:\n\n${factualBlock}\n\nRetorne um JSON com exatamente as 9 chaves: commercial_title, short_description, instagram_persuasive_text, instagram_caption, instagram_stories_text, whatsapp_status_text, whatsapp_group_message, hashtags, call_to_action.`;

  return callGeminiJsonApi<ProductContentFields>({
    prompt,
    responseSchema: {
      type: "OBJECT",
      properties: {
        commercial_title: { type: "STRING" },
        short_description: { type: "STRING" },
        instagram_persuasive_text: { type: "STRING" },
        instagram_caption: { type: "STRING" },
        instagram_stories_text: { type: "STRING" },
        whatsapp_status_text: { type: "STRING" },
        whatsapp_group_message: { type: "STRING" },
        hashtags: { type: "STRING" },
        call_to_action: { type: "STRING" },
      },
      required: [
        "commercial_title",
        "short_description",
        "instagram_persuasive_text",
        "instagram_caption",
        "instagram_stories_text",
        "whatsapp_status_text",
        "whatsapp_group_message",
        "hashtags",
        "call_to_action",
      ],
    },
  });
}

export async function regenerateSingleContentField(params: {
  ctx: ProductPromptContext;
  field: AiContentFieldKey;
  currentText?: string;
  customInstruction?: string;
}): Promise<GeminiGenerationResult<{ value: string }>> {
  const fieldMeta = AI_CONTENT_FIELDS.find((f) => f.key === params.field);
  const factualBlock = buildFactualProductPromptData(params.ctx);

  const prompt = [
    `Gere uma NOVA variação APENAS para o campo "${fieldMeta?.label ?? params.field}" (${fieldMeta?.description ?? ""}).`,
    "",
    "DADOS VERIFICADOS DO PRODUTO:",
    factualBlock,
    params.currentText?.trim()
      ? `\nVersão anterior (crie uma alternativa diferente e melhorada):\n${params.currentText.trim()}`
      : "",
    params.customInstruction?.trim()
      ? `\nInstrução adicional do proprietário: ${params.customInstruction.trim()}`
      : "",
    '\nRetorne um JSON com a chave "value" contendo apenas o novo texto deste campo.',
  ]
    .filter(Boolean)
    .join("\n");

  return callGeminiJsonApi<{ value: string }>({
    prompt,
    responseSchema: {
      type: "OBJECT",
      properties: {
        value: { type: "STRING" },
      },
      required: ["value"],
    },
  });
}
