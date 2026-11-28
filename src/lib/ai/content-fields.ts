import type { AiContentFieldKey, ProductContentFields } from "@/types/database";

export interface AiContentFieldMeta {
  key: AiContentFieldKey;
  label: string;
  description: string;
  rows: number;
  channelHint: string;
}

export const AI_CONTENT_FIELDS: AiContentFieldMeta[] = [
  {
    key: "commercial_title",
    label: "Título comercial atrativo",
    description: "Chamada principal fiel ao produto, sem exageros ou promessas falsas",
    rows: 2,
    channelHint: "Geral",
  },
  {
    key: "short_description",
    label: "Descrição curta",
    description: "Resumo objetivo dos benefícios reais informados",
    rows: 3,
    channelHint: "Catálogo",
  },
  {
    key: "instagram_persuasive_text",
    label: "Texto persuasivo para Instagram",
    description: "Copy envolvente focada em utilidade real do achadinho",
    rows: 4,
    channelHint: "Instagram",
  },
  {
    key: "instagram_caption",
    label: "Legenda para Instagram (Feed)",
    description: "Legenda pronta com divulgação de link de afiliado e aviso de preço",
    rows: 5,
    channelHint: "Instagram Feed",
  },
  {
    key: "instagram_stories_text",
    label: "Texto para Instagram Stories",
    description: "Texto curto e direto pensado para Stories com sticker de link",
    rows: 3,
    channelHint: "Instagram Stories",
  },
  {
    key: "whatsapp_status_text",
    label: "Texto para WhatsApp Status",
    description: "Texto conciso para compartilhamento assistido no Status",
    rows: 3,
    channelHint: "WhatsApp Status",
  },
  {
    key: "whatsapp_group_message",
    label: "Mensagem para grupos de WhatsApp",
    description: "Mensagem formatada com negrito (*texto*), link de afiliado preservado e aviso",
    rows: 5,
    channelHint: "WhatsApp Grupos",
  },
  {
    key: "hashtags",
    label: "Hashtags relevantes",
    description: "Hashtags segmentadas e transparentes (incluindo #publi ou #afiliado)",
    rows: 2,
    channelHint: "Descoberta",
  },
  {
    key: "call_to_action",
    label: "Chamadas para ação (CTAs)",
    description: "Opções de CTA claras para bio, sticker de link ou mensagem",
    rows: 2,
    channelHint: "Conversão",
  },
];

export const EMPTY_CONTENT_FIELDS: ProductContentFields = {
  commercial_title: "",
  short_description: "",
  instagram_persuasive_text: "",
  instagram_caption: "",
  instagram_stories_text: "",
  whatsapp_status_text: "",
  whatsapp_group_message: "",
  hashtags: "",
  call_to_action: "",
};

/**
 * Tabela de referência aproximada (USD por 1M tokens) para estimativa de custo Gemini.
 * Referência pública padrão do Gemini 2.5 Flash / 2.0 Flash.
 */
export function estimateGeminiCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const lower = model.toLowerCase();
  let inputRatePer1M = 0.15;
  let outputRatePer1M = 0.6;

  if (lower.includes("pro")) {
    inputRatePer1M = 1.25;
    outputRatePer1M = 10.0;
  } else if (lower.includes("flash-lite")) {
    inputRatePer1M = 0.075;
    outputRatePer1M = 0.3;
  }

  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * inputRatePer1M +
    (Math.max(0, outputTokens) / 1_000_000) * outputRatePer1M;

  return Number(cost.toFixed(6));
}

export interface ProductPromptContext {
  title: string;
  description?: string | null;
  category?: string | null;
  marketplaceName: string;
  marketplaceSlug: string;
  currentPrice?: number | null;
  previousPrice?: number | null;
  discountPercent?: number | null;
  priceConfirmed?: boolean;
  couponCode?: string | null;
  affiliateUrl: string;
  profileName?: string;
  instagramHandle?: string | null;
}

export function buildFactualProductPromptData(ctx: ProductPromptContext): string {
  const lines: string[] = [
    `Nome do produto: ${ctx.title}`,
    `Marketplace: ${ctx.marketplaceName}`,
    `Link de afiliado (PRESERVAR INTEGRALMENTE sem alterar nenhum caractere): ${ctx.affiliateUrl}`,
  ];

  if (ctx.category?.trim()) lines.push(`Categoria: ${ctx.category.trim()}`);
  if (ctx.description?.trim()) lines.push(`Descrição informada: ${ctx.description.trim()}`);

  if (ctx.priceConfirmed && ctx.currentPrice !== null && ctx.currentPrice !== undefined) {
    lines.push(
      `Preço atual CONFIRMADO: R$ ${ctx.currentPrice.toFixed(2).replace(".", ",")}`
    );
    if (
      ctx.previousPrice !== null &&
      ctx.previousPrice !== undefined &&
      ctx.previousPrice > ctx.currentPrice
    ) {
      lines.push(
        `Preço anterior COMPROVADO: R$ ${ctx.previousPrice.toFixed(2).replace(".", ",")}`
      );
      if (ctx.discountPercent !== null && ctx.discountPercent !== undefined) {
        lines.push(`Percentual de desconto calculado: ${ctx.discountPercent}%`);
      }
    }
  } else {
    lines.push(
      "Preço e desconto: NÃO CONFIRMADOS — PROIBIDO inventar ou mencionar qualquer valor numérico de preço ou percentual de desconto."
    );
  }

  if (ctx.couponCode?.trim()) {
    lines.push(`Cupom disponível informado: ${ctx.couponCode.trim()}`);
  } else {
    lines.push("Cupom: NENHUM — PROIBIDO inventar ou mencionar cupom.");
  }

  if (ctx.profileName) lines.push(`Perfil divulgador: ${ctx.profileName}`);
  if (ctx.instagramHandle) lines.push(`Instagram do perfil: @${ctx.instagramHandle.replace(/^@/, "")}`);

  if (ctx.marketplaceSlug === "amazon") {
    lines.push(
      'Conformidade obrigatória Amazon: incluir aviso claro de associado ("Como associado da Amazon, ganho com compras qualificadas") e aviso de que preço/estoque podem mudar.'
    );
  } else {
    lines.push(
      "Conformidade obrigatória: identificar claramente que é publicidade/link de afiliado (#publi / Link de afiliado) e que preço e disponibilidade podem mudar a qualquer momento."
    );
  }

  return lines.join("\n");
}
