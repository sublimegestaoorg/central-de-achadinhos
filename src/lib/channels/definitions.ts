import type { ChannelAuthProvider, SocialChannelType, SocialPlatform } from "@/types/database";

export interface ChannelCapabilityInfo {
  channelType: SocialChannelType;
  platform: SocialPlatform;
  shortLabel: string;
  formatLabel: string;
  authProviderLabel: string;
  authProvider: ChannelAuthProvider;
  phase1Mode: string;
  futureIntegrationNote: string;
  complianceNote: string;
}

export const CHANNEL_CAPABILITIES: Record<SocialChannelType, ChannelCapabilityInfo> = {
  instagram_business_feed: {
    channelType: "instagram_business_feed",
    platform: "instagram",
    shortLabel: "Instagram Feed",
    formatLabel: "Feed (Conta Business)",
    authProviderLabel: "Meta Graph API (OAuth 2.0)",
    authProvider: "meta_graph_api",
    phase1Mode: "Configuração e preparação de legendas/aprovação (não conectado na Fase 1)",
    futureIntegrationNote:
      "Na Fase 2, a publicação será autenticada oficialmente pela Meta Graph API vinculada à Conta Business e Página do Facebook.",
    complianceNote: "Requer conta Instagram Professional (Business) e aprovação humana prévia.",
  },
  instagram_business_stories: {
    channelType: "instagram_business_stories",
    platform: "instagram",
    shortLabel: "Instagram Stories",
    formatLabel: "Stories (Conta Business)",
    authProviderLabel: "Meta Graph API (OAuth 2.0)",
    authProvider: "meta_graph_api",
    phase1Mode: "Configuração e roteiro de Stories com link de afiliado (não conectado na Fase 1)",
    futureIntegrationNote:
      "Preparado para publicação via Meta Graph API (Stories) e apoio à inclusão manual de sticker de link quando necessário.",
    complianceNote: "Incluir identificação clara de link de afiliado nos Stories.",
  },
  whatsapp_business_status: {
    channelType: "whatsapp_business_status",
    platform: "whatsapp",
    shortLabel: "WhatsApp Status",
    formatLabel: "Status (WhatsApp Business)",
    authProviderLabel: "Compartilhamento assistido",
    authProvider: "manual_share",
    phase1Mode: "Compartilhamento assistido (cópia formatada) — sem automações não oficiais",
    futureIntegrationNote:
      "A Meta não oferece API oficial para postagem automática em Status; o fluxo permanecerá assistido para manter conformidade total.",
    complianceNote: "Nunca utilizar bibliotecas ou robôs não oficiais de automação do WhatsApp.",
  },
  whatsapp_business_group: {
    channelType: "whatsapp_business_group",
    platform: "whatsapp",
    shortLabel: "WhatsApp Grupos",
    formatLabel: "Grupos (WhatsApp Business)",
    authProviderLabel: "Compartilhamento assistido",
    authProvider: "manual_share",
    phase1Mode: "Preparação de texto/mídia pronta para envio manual em grupos autorizados",
    futureIntegrationNote:
      "Envios em grupos seguem o fluxo assistido pelo proprietário, evitando qualquer automação não oficial que viole os termos do WhatsApp.",
    complianceNote: "Respeitar regras do grupo e divulgar claramente links de afiliado.",
  },
  whatsapp_official_api: {
    channelType: "whatsapp_official_api",
    platform: "whatsapp",
    shortLabel: "WhatsApp API Oficial",
    formatLabel: "Mensagens Individuais Autorizadas (Cloud API)",
    authProviderLabel: "WhatsApp Business Cloud API (Meta)",
    authProvider: "whatsapp_cloud_api",
    phase1Mode: "Estrutura preparada para credenciais oficiais (não conectado na Fase 1)",
    futureIntegrationNote:
      "Na Fase 2, suportará templates aprovados pela Meta via WhatsApp Business Cloud API somente para contatos com opt-in explícito.",
    complianceNote: "Obrigatório consentimento prévio (opt-in) e templates aprovados pela Meta.",
  },
};
