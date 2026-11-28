import type { WhatsAppShareMode } from "@/types/database";

export interface WhatsAppAssistedPayload {
  mode: WhatsAppShareMode;
  messageText: string;
  waMeUrl: string;
  disclaimer: string;
}

/**
 * Monta mensagem assistida para WhatsApp Business App preservando integralmente
 * o link de afiliado e garantindo transparência publicitária.
 * Nunca automatiza Status ou Grupos via ferramentas não oficiais.
 */
export function buildWhatsAppAssistedShare(params: {
  mode: WhatsAppShareMode;
  productTitle: string;
  caption: string;
  affiliateUrl: string | null;
  recipientPhone?: string;
}): WhatsAppAssistedPayload {
  const baseText = params.caption.trim() || params.productTitle;
  const linkAlreadyIncluded =
    params.affiliateUrl && baseText.includes(params.affiliateUrl);

  const finalText = [
    baseText,
    params.affiliateUrl && !linkAlreadyIncluded ? `\nAcesse aqui: ${params.affiliateUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n")
    .trim();

  const cleanPhone = params.recipientPhone?.replace(/\D/g, "") ?? "";
  const waMeUrl = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(finalText)}`
    : `https://wa.me/?text=${encodeURIComponent(finalText)}`;

  const disclaimer =
    params.mode === "status"
      ? "A API oficial da Meta não publica automaticamente em Status do WhatsApp. Use o compartilhamento nativo do aparelho ou copie texto/imagem para o WhatsApp Business App."
      : params.mode === "group"
        ? "A API oficial não envia livremente em grupos. Selecione manualmente o grupo autorizado no WhatsApp Business App após abrir o compartilhamento."
        : "Envio assistido pelo WhatsApp Business App para contatos individuais autorizados.";

  return {
    mode: params.mode,
    messageText: finalText,
    waMeUrl,
    disclaimer,
  };
}
