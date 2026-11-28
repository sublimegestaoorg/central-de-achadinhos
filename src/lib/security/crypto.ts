import crypto from "node:crypto";

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

function deriveKey(rawKey: string): Buffer {
  return crypto.createHash("sha256").update(rawKey, "utf8").digest();
}

/**
 * Criptografia autenticada AES-256-GCM para tokens OAuth armazenados no banco.
 */
export function encryptSecret(plaintext: string, rawEncryptionKey: string): EncryptedPayload {
  if (!rawEncryptionKey || rawEncryptionKey.trim().length < 16) {
    throw new Error("TOKEN_ENCRYPTION_KEY inválida ou ausente (mínimo 16 caracteres).");
  }
  const key = deriveKey(rawEncryptionKey.trim());
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString("hex"),
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
  };
}

export function decryptSecret(payload: EncryptedPayload, rawEncryptionKey: string): string {
  if (!rawEncryptionKey || rawEncryptionKey.trim().length < 16) {
    throw new Error("TOKEN_ENCRYPTION_KEY inválida ou ausente.");
  }
  const key = deriveKey(rawEncryptionKey.trim());
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(payload.iv, "hex")
  );
  decipher.setAuthTag(Buffer.from(payload.authTag, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * Assinatura HMAC-SHA256 para o parâmetro `state` do fluxo OAuth (anti-CSRF).
 */
export function createSignedOAuthState(
  payload: { userId: string; nonce: string; issuedAt: number },
  secret: string
): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", deriveKey(secret))
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedOAuthState(
  state: string,
  secret: string,
  maxAgeMs = 15 * 60 * 1000
): { valid: boolean; userId?: string; reason?: string } {
  const parts = state.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { valid: false, reason: "Formato de state inválido." };
  }
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac("sha256", deriveKey(secret))
    .update(encoded)
    .digest("base64url");

  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { valid: false, reason: "Assinatura OAuth inválida." };
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      userId?: string;
      issuedAt?: number;
    };
    if (!parsed.userId || !parsed.issuedAt) {
      return { valid: false, reason: "Payload OAuth incompleto." };
    }
    if (Date.now() - parsed.issuedAt > maxAgeMs) {
      return { valid: false, reason: "Sessão OAuth expirada. Inicie a conexão novamente." };
    }
    return { valid: true, userId: parsed.userId };
  } catch {
    return { valid: false, reason: "Payload OAuth corrompido." };
  }
}

/**
 * Hash determinístico SHA-256 do conteúdo de um job de publicação.
 * Usado pela trava de aprovação obrigatória: qualquer edição altera o hash e invalida a aprovação.
 */
export function computePublicationContentHash(input: {
  caption: string;
  mediaUrls: string[];
  socialChannelId: string;
  affiliateLinkId?: string | null;
  mediaType?: string;
}): string {
  const canonical = JSON.stringify({
    caption: input.caption.trim(),
    mediaUrls: [...input.mediaUrls].map((u) => u.trim()),
    socialChannelId: input.socialChannelId,
    affiliateLinkId: input.affiliateLinkId ?? null,
    mediaType: input.mediaType ?? "image",
  });
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}
