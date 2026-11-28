import type { MarketplaceSlug } from "@/types/database";

export interface ClickTrackingPolicy {
  marketplaceSlug: MarketplaceSlug;
  directRedirectAllowed: boolean;
  preservesExactAffiliateUrl: boolean;
  collectsPii: false;
  policySummary: string;
}

/**
 * Políticas de rastreamento de cliques por marketplace.
 * CRÍTICO: Amazon Associados proíbe redirecionadores/mascaramento (cloaking) —
 * portanto links da Amazon não usam rota de redirecionamento intermediária e usam
 * exclusivamente os relatórios oficiais de cliques do painel Amazon Associados.
 */
export function getClickTrackingPolicy(slug: MarketplaceSlug): ClickTrackingPolicy {
  if (slug === "amazon") {
    return {
      marketplaceSlug: "amazon",
      directRedirectAllowed: false,
      preservesExactAffiliateUrl: true,
      collectsPii: false,
      policySummary:
        "Amazon Associados proíbe mascaramento/redirecionadores personalizados. Use sempre o link oficial amazon.com.br ou amzn.to e importe cliques pelos relatórios oficiais.",
    };
  }

  if (slug === "mercadolivre") {
    return {
      marketplaceSlug: "mercadolivre",
      directRedirectAllowed: true,
      preservesExactAffiliateUrl: true,
      collectsPii: false,
      policySummary:
        "Contabilização interna opcional permitida preservando integralmente o link oficial de afiliado do Mercado Livre, sem alterar parâmetros nem coletar dados pessoais.",
    };
  }

  if (slug === "shopee") {
    return {
      marketplaceSlug: "shopee",
      directRedirectAllowed: true,
      preservesExactAffiliateUrl: true,
      collectsPii: false,
      policySummary:
        "Contabilização interna opcional permitida preservando integralmente o offerLink/sub-IDs da Shopee, complementada pelos relatórios oficiais da Shopee Affiliate.",
    };
  }

  return {
    marketplaceSlug: "other",
    directRedirectAllowed: false,
    preservesExactAffiliateUrl: true,
    collectsPii: false,
    policySummary: "Utilize os relatórios oficiais do programa de afiliados.",
  };
}
