import "server-only";
import { META_GRAPH_VERSION } from "@/lib/social/instagram.server";
import { logEvent } from "@/lib/logger";

export interface WhatsAppCloudSendResult {
  ok: boolean;
  notConfigured?: boolean;
  externalMessageId?: string;
  error?: string;
}

/**
 * Módulo opcional de WhatsApp Business Cloud API para mensagens individuais autorizadas.
 * Exige opt-in explícito do destinatário e template aprovado pela Meta.
 * Nunca usado para Status ou envio em massa para grupos.
 */
export async function sendWhatsAppCloudTemplateMessage(params: {
  recipientPhoneE164: string;
  templateName: string;
  languageCode?: string;
  bodyParameters?: string[];
  optInConfirmed: boolean;
}): Promise<WhatsAppCloudSendResult> {
  if (!params.optInConfirmed) {
    return {
      ok: false,
      error:
        "Envio bloqueado: a política da Meta exige consentimento (opt-in) explícito do destinatário.",
    };
  }

  const token = process.env.WHATSAPP_CLOUD_API_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();

  if (!token || !phoneNumberId) {
    return {
      ok: false,
      notConfigured: true,
      error:
        "WhatsApp Cloud API não configurada no backend (WHATSAPP_CLOUD_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID). Utilize o fluxo assistido do WhatsApp Business App.",
    };
  }

  const cleanPhone = params.recipientPhoneE164.replace(/\D/g, "");
  if (cleanPhone.length < 10 || cleanPhone.length > 15) {
    return { ok: false, error: "Número de telefone inválido (use formato internacional DDI+DDD+Número)." };
  }

  const components =
    params.bodyParameters && params.bodyParameters.length > 0
      ? [
          {
            type: "body",
            parameters: params.bodyParameters.map((text) => ({ type: "text", text })),
          },
        ]
      : [];

  try {
    const res = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
        phoneNumberId
      )}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: cleanPhone,
          type: "template",
          template: {
            name: params.templateName,
            language: { code: params.languageCode || "pt_BR" },
            ...(components.length > 0 ? { components } : {}),
          },
        }),
        cache: "no-store",
      }
    );

    const json = (await res.json()) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };

    if (!res.ok || !json.messages?.[0]?.id) {
      return {
        ok: false,
        error:
          json.error?.message ?? `WhatsApp Cloud API retornou HTTP ${res.status}.`,
      };
    }

    return {
      ok: true,
      externalMessageId: json.messages[0].id,
    };
  } catch (error) {
    logEvent("error", "whatsapp_cloud_send_exception", "Falha na WhatsApp Cloud API", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return { ok: false, error: "Erro de comunicação com a WhatsApp Cloud API." };
  }
}
