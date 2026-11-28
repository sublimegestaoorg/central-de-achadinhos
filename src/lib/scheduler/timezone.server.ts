// Módulo exclusivo do servidor (nome .server.ts): usa `node:crypto` e por isso
// não pode ser importado por componentes de cliente.
import crypto from "node:crypto";

/**
 * Gera chave de idempotência determinística por job + conteúdo aprovado + janela de agendamento
 * para impedir publicações duplicadas em reprocessamentos ou concorrência de workers.
 */
export function buildPublicationIdempotencyKey(params: {
  publicationJobId: string;
  approvedContentHash: string;
  channelId: string;
  scheduledForIso?: string | null;
}): string {
  const raw = `${params.publicationJobId}:${params.channelId}:${params.approvedContentHash}:${
    params.scheduledForIso ?? "immediate"
  }`;
  return `pub_${crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32)}`;
}
