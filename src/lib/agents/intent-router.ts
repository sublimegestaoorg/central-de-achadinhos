import type { AgentSlug } from "@/types/agents";

export interface RoutedIntentPlan {
  primaryAgent: AgentSlug;
  involvedAgents: AgentSlug[];
  intentKey:
    | "radar_best_offers"
    | "radar_price_drops"
    | "radar_suggestions_batch"
    | "marketing_create_campaign"
    | "analyst_weekly_performance"
    | "analyst_top_sellers"
    | "analyst_campaigns_attention"
    | "operations_check_errors"
    | "general_overview";
  extractedParams: {
    category?: string;
    quantity?: number;
    maxPrice?: number;
    period?: "daily" | "weekly" | "monthly";
  };
  steps: Array<{
    agentSlug: AgentSlug;
    taskType: string;
    title: string;
  }>;
  complexity: "simple" | "complex";
}

const KNOWN_CATEGORIES = [
  "tecnologia",
  "beleza",
  "casa",
  "cozinha",
  "cuidados pessoais",
  "moda",
  "eletrônicos",
  "eletronicos",
  "informática",
  "informatica",
  "esporte",
  "pet",
  "infantil",
  "saúde",
  "saude",
  "automotivo",
];

function extractCategory(text: string): string | undefined {
  const lower = text.toLowerCase();
  for (const cat of KNOWN_CATEGORIES) {
    if (lower.includes(cat)) {
      return cat;
    }
  }
  return undefined;
}

function extractQuantity(text: string): number | undefined {
  const match = text.match(/\b(\d{1,2})\s+(produtos?|sugest[oõ]es?|achadinhos?|ofertas?|conte[uú]dos?)/i);
  if (!match) return undefined;
  const num = Number(match[1]);
  if (Number.isFinite(num) && num >= 1 && num <= 20) return num;
  return undefined;
}

function extractMaxPrice(text: string): number | undefined {
  const match = text.match(/(?:abaixo\s+de|at[eé]|menos\s+de)\s*r?\$?\s*(\d{2,5})/i);
  if (!match) return undefined;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

/**
 * Roteador determinístico do Assistente Central (sem custo de LLM).
 * Interpreta solicitações em português e decompõe tarefas complexas entre os 4 especialistas.
 */
export function routeCoordinatorIntent(userMessage: string): RoutedIntentPlan {
  const normalized = userMessage.trim().toLowerCase();
  const category = extractCategory(normalized);
  const quantity = extractQuantity(normalized);
  const maxPrice = extractMaxPrice(normalized);

  // 1. Campanhas em lote / Marketing
  if (
    /(campanha|divulga[cç][aã]o|legenda|stories|reels|copy|crie\s+uma\s+campanha|prepare\s+uma\s+campanha)/i.test(
      normalized
    ) &&
    !/(precisam\s+de\s+aten[cç][aã]o|baixo\s+desempenho|performando\s+melhor)/i.test(normalized)
  ) {
    const qty = quantity ?? 5;
    return {
      primaryAgent: "marketing_agent",
      involvedAgents: ["marketing_agent", "radar_agent"],
      intentKey: "marketing_create_campaign",
      extractedParams: { category, quantity: qty, maxPrice },
      steps: [
        {
          agentSlug: "marketing_agent",
          taskType: "select_valid_products",
          title: `Selecionar até ${qty} produtos válidos${category ? ` de ${category}` : ""}`,
        },
        {
          agentSlug: "marketing_agent",
          taskType: "prepare_campaign_materials",
          title: "Gerar textos, orientações de artes e enviar campanha para aprovação humana",
        },
      ],
      complexity: "complex",
    };
  }

  // 2. Erros de publicação / Operações / Saúde / Integrações / Tokens
  if (
    /(erro|falha|desconectad|token|expirad|agendamento|sa[uú]de|opera[cç][oõ]es|consumo\s+de\s+ia|or[cç]amento|desatualizad)/i.test(
      normalized
    )
  ) {
    return {
      primaryAgent: "operations_agent",
      involvedAgents: ["operations_agent"],
      intentKey: "operations_check_errors",
      extractedParams: {},
      steps: [
        {
          agentSlug: "operations_agent",
          taskType: "audit_operations_health",
          title: "Auditar publicações com erro, integrações, tokens, Radar e orçamento de IA",
        },
      ],
      complexity: "simple",
    };
  }

  // 3. Queda de preço / Produtos monitorados
  if (/(queda\s+de\s+pre[cç]o|caiu\s+de\s+pre[cç]o|baixou|monitorad|cupom|cupons)/i.test(normalized)) {
    return {
      primaryAgent: "radar_agent",
      involvedAgents: ["radar_agent"],
      intentKey: "radar_price_drops",
      extractedParams: { category, maxPrice },
      steps: [
        {
          agentSlug: "radar_agent",
          taskType: "analyze_price_drops_and_coupons",
          title: "Verificar quedas de preço comprovadas e cupons ativos no Radar",
        },
      ],
      complexity: "simple",
    };
  }

  // 4. Sugestões de achadinhos em lote / Melhores ofertas de hoje
  if (
    /(melhores\s+ofertas|ofertas\s+de\s+hoje|oportunidades|sugest[oõ]es\s+de\s+achadinhos|o\s+que\s+divulgar\s+hoje|o\s+que\s+devo\s+divulgar)/i.test(
      normalized
    )
  ) {
    const qty = quantity ?? 10;
    const isBatch = /sugest[oõ]es|\d+/.test(normalized);
    return {
      primaryAgent: "radar_agent",
      involvedAgents: isBatch ? ["radar_agent", "analyst_agent"] : ["radar_agent"],
      intentKey: isBatch ? "radar_suggestions_batch" : "radar_best_offers",
      extractedParams: { category, quantity: qty, maxPrice },
      steps: [
        {
          agentSlug: "radar_agent",
          taskType: "rank_radar_opportunities",
          title: `Classificar melhores oportunidades reais do Radar${category ? ` (${category})` : ""}`,
        },
        ...(isBatch
          ? [
              {
                agentSlug: "analyst_agent" as AgentSlug,
                taskType: "cross_check_winners",
                title: "Cruzar sugestões com histórico de desempenho dos produtos",
              },
            ]
          : []),
      ],
      complexity: isBatch ? "complex" : "simple",
    };
  }

  // 5. Campanhas que precisam de atenção / Retirar produtos
  if (
    /(campanhas?\s+(que\s+)?precisam\s+de\s+aten[cç][aã]o|baixo\s+desempenho|retirar\s+das\s+campanhas|cliques\s+e\s+poucas\s+vendas)/i.test(
      normalized
    )
  ) {
    return {
      primaryAgent: "analyst_agent",
      involvedAgents: ["analyst_agent", "operations_agent"],
      intentKey: "analyst_campaigns_attention",
      extractedParams: { period: "monthly" },
      steps: [
        {
          agentSlug: "analyst_agent",
          taskType: "audit_campaign_performance",
          title: "Identificar campanhas e produtos com baixo retorno ou cliques sem venda",
        },
      ],
      complexity: "complex",
    };
  }

  // 6. Produtos que mais venderam / Marketplace líder / Categorias crescendo
  if (
    /(mais\s+venderam|mais\s+vendidos|qual\s+marketplace|qual\s+produto\s+merece|categorias?\s+.*crescendo|comiss[oõ]es)/i.test(
      normalized
    )
  ) {
    return {
      primaryAgent: "analyst_agent",
      involvedAgents: ["analyst_agent"],
      intentKey: "analyst_top_sellers",
      extractedParams: { period: "monthly", category },
      steps: [
        {
          agentSlug: "analyst_agent",
          taskType: "analyze_top_sellers_and_marketplaces",
          title: "Analisar vendas atribuídas, comissões, marketplaces e categorias",
        },
      ],
      complexity: "complex",
    };
  }

  // 7. Desempenho da semana / mês / dia
  if (/(desempenho|resultado|relat[oó]rio|semana|m[eê]s|resumo\s+di[aá]rio)/i.test(normalized)) {
    const period: "daily" | "weekly" | "monthly" = /hoje|di[aá]rio/.test(normalized)
      ? "daily"
      : /m[eê]s|mensal/.test(normalized)
      ? "monthly"
      : "weekly";
    return {
      primaryAgent: "analyst_agent",
      involvedAgents: ["analyst_agent", "operations_agent"],
      intentKey: "analyst_weekly_performance",
      extractedParams: { period },
      steps: [
        {
          agentSlug: "analyst_agent",
          taskType: `generate_${period}_report`,
          title: `Gerar análise real de desempenho (${period})`,
        },
        {
          agentSlug: "operations_agent",
          taskType: "check_blocking_issues",
          title: "Conferir se há pendências ou falhas operacionais no período",
        },
      ],
      complexity: "complex",
    };
  }

  // 8. Panorama geral coordenado
  return {
    primaryAgent: "central_assistant",
    involvedAgents: ["radar_agent", "analyst_agent", "operations_agent"],
    intentKey: "general_overview",
    extractedParams: { category, quantity, maxPrice, period: "weekly" },
    steps: [
      {
        agentSlug: "radar_agent",
        taskType: "scan_top_opportunities",
        title: "Consultar oportunidades ativas no Radar",
      },
      {
        agentSlug: "analyst_agent",
        taskType: "summarize_recent_results",
        title: "Consolidar métricas reais recentes",
      },
      {
        agentSlug: "operations_agent",
        taskType: "check_system_health",
        title: "Verificar alertas operacionais e aprovações pendentes",
      },
    ],
    complexity: "complex",
  };
}
