import type { MarketplaceSlug } from "@/types/database";

export interface MarketplaceUrlValidationResult {
  valid: boolean;
  reason?: string;
}

export interface MarketplaceAdapterDefinition {
  key: "mercadolivre" | "shopee" | "amazon";
  slug: MarketplaceSlug;
  displayName: string;
  code: string;
  allowedDomains: string[];
  officialProgramName: string;
  requiredBackendEnvVars: string[];
  phase2Capabilities: string[];
  complianceHighlights: string[];
  validateProductUrl: (url: string) => MarketplaceUrlValidationResult;
}

function validateDomain(url: string, allowedDomains: string[], label: string): MarketplaceUrlValidationResult {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, reason: "A URL precisa começar com https:// ou http://." };
    }
    const hostname = parsed.hostname.toLowerCase();
    const matches = allowedDomains.some(
      (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
    );
    if (!matches) {
      return {
        valid: false,
        reason: `Domínio "${hostname}" não corresponde aos domínios oficiais cadastrados para ${label} (${allowedDomains.join(", ")}).`,
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: "URL inválida." };
  }
}

export const MARKETPLACE_ADAPTERS: Record<"mercadolivre" | "shopee" | "amazon", MarketplaceAdapterDefinition> = {
  mercadolivre: {
    key: "mercadolivre",
    slug: "mercadolivre",
    displayName: "Mercado Livre",
    code: "ML_BR",
    allowedDomains: ["mercadolivre.com.br", "meli.la", "mercadolibre.com"],
    officialProgramName: "Programa de Afiliados Mercado Livre",
    requiredBackendEnvVars: ["MERCADOLIVRE_CLIENT_ID", "MERCADOLIVRE_CLIENT_SECRET"],
    phase2Capabilities: [
      "Consulta oficial de metadados de produto via API autorizada",
      "Validação de disponibilidade e faixa de preço sem scraping",
      "Geração e validação de links de afiliado com tag oficial",
    ],
    complianceHighlights: [
      "Divulgação explícita de link de afiliado",
      "Proibido scraping indiscriminado de páginas",
      "Aviso de preço sujeito a alteração",
    ],
    validateProductUrl: (url) =>
      validateDomain(url, ["mercadolivre.com.br", "meli.la", "mercadolibre.com"], "Mercado Livre"),
  },
  shopee: {
    key: "shopee",
    slug: "shopee",
    displayName: "Shopee",
    code: "SHOPEE_BR",
    allowedDomains: ["shopee.com.br", "s.shopee.com.br", "shope.ee"],
    officialProgramName: "Shopee Affiliate Program (Open API)",
    requiredBackendEnvVars: ["SHOPEE_AFFILIATE_APP_ID", "SHOPEE_AFFILIATE_SECRET"],
    phase2Capabilities: [
      "Consulta de ofertas via Shopee Affiliate Open API",
      "Geração de short links rastreáveis oficiais",
      "Consulta de comissão e validade de cupons oficiais",
    ],
    complianceHighlights: [
      "Transparência sobre link de afiliado Shopee",
      "Uso exclusivo da Open API oficial ou painel autorizado",
      "Respeito às diretrizes de uso da marca Shopee",
    ],
    validateProductUrl: (url) =>
      validateDomain(url, ["shopee.com.br", "s.shopee.com.br", "shope.ee"], "Shopee"),
  },
  amazon: {
    key: "amazon",
    slug: "amazon",
    displayName: "Amazon",
    code: "AMAZON_BR",
    allowedDomains: ["amazon.com.br", "amzn.to", "a.co"],
    officialProgramName: "Amazon Associados (PA-API 5.0)",
    requiredBackendEnvVars: [
      "AMAZON_PAAPI_ACCESS_KEY",
      "AMAZON_PAAPI_SECRET_KEY",
      "AMAZON_PARTNER_TAG",
    ],
    phase2Capabilities: [
      "Consulta oficial por ASIN via Product Advertising API (PA-API 5.0)",
      "Atualização de preço e disponibilidade com timestamp obrigatório",
      "Validação automática da partner tag oficial",
    ],
    complianceHighlights: [
      "Declaração obrigatória de Associado Amazon",
      "Proibido mascarar links (cloaking) ou cachear preços sem aviso",
      "Uso exclusivo de imagens e dados autorizados pela PA-API",
    ],
    validateProductUrl: (url) =>
      validateDomain(url, ["amazon.com.br", "amzn.to", "a.co"], "Amazon"),
  },
};

export function getMarketplaceAdapter(
  adapterKey: string
): MarketplaceAdapterDefinition | null {
  if (adapterKey === "mercadolivre" || adapterKey === "shopee" || adapterKey === "amazon") {
    return MARKETPLACE_ADAPTERS[adapterKey];
  }
  return null;
}
