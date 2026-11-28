import "server-only";

export interface ServerEnvStatus {
  hasServiceRoleKey: boolean;
  hasTokenEncryptionKey: boolean;
  hasCronSecret: boolean;
  configuredIntegrations: {
    mercadolivre: boolean;
    shopee: boolean;
    amazon: boolean;
    metaGraphApi: boolean;
    whatsappCloudApi: boolean;
    geminiAi: boolean;
  };
}

/**
 * Variáveis estritamente de backend. Nunca expor valores ao cliente.
 */
export function getServerEnvStatus(): ServerEnvStatus {
  return {
    hasServiceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    hasTokenEncryptionKey: Boolean(process.env.TOKEN_ENCRYPTION_KEY?.trim()),
    hasCronSecret: Boolean(process.env.CRON_SECRET?.trim()),
    configuredIntegrations: {
      mercadolivre: Boolean(
        process.env.MERCADOLIVRE_CLIENT_ID?.trim() &&
          process.env.MERCADOLIVRE_CLIENT_SECRET?.trim()
      ),
      shopee: Boolean(
        process.env.SHOPEE_AFFILIATE_APP_ID?.trim() &&
          process.env.SHOPEE_AFFILIATE_SECRET?.trim()
      ),
      amazon: Boolean(
        process.env.AMAZON_PAAPI_ACCESS_KEY?.trim() &&
          process.env.AMAZON_PAAPI_SECRET_KEY?.trim() &&
          process.env.AMAZON_PARTNER_TAG?.trim()
      ),
      metaGraphApi: Boolean(
        process.env.META_APP_ID?.trim() && process.env.META_APP_SECRET?.trim()
      ),
      whatsappCloudApi: Boolean(
        process.env.WHATSAPP_CLOUD_API_TOKEN?.trim() &&
          process.env.WHATSAPP_PHONE_NUMBER_ID?.trim()
      ),
      geminiAi: Boolean(process.env.GEMINI_API_KEY?.trim()),
    },
  };
}
