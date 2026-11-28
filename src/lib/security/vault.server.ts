import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin.server";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";

export interface StoredTokenRecord {
  id: string;
  accessToken: string;
  scopes: string[];
  expiresAt: string | null;
  lastRefreshedAt: string | null;
}

function getEncryptionKey(): string | null {
  const key = process.env.TOKEN_ENCRYPTION_KEY?.trim() ?? "";
  return key.length >= 16 ? key : null;
}

export async function saveEncryptedIntegrationToken(params: {
  userId: string;
  socialAccountId: string;
  provider: "meta_instagram" | "whatsapp_cloud_api";
  accessToken: string;
  scopes: string[];
  expiresAt: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  const admin = createSupabaseAdminClient();
  const key = getEncryptionKey();
  if (!admin || !key) {
    return {
      ok: false,
      error:
        "Cofre de tokens indisponível: configure SUPABASE_SERVICE_ROLE_KEY e TOKEN_ENCRYPTION_KEY no backend.",
    };
  }

  const encrypted = encryptSecret(params.accessToken, key);
  const { error } = await admin.from("integration_tokens").upsert(
    {
      user_id: params.userId,
      social_account_id: params.socialAccountId,
      provider: params.provider,
      encrypted_access_token: encrypted.ciphertext,
      token_iv: encrypted.iv,
      token_auth_tag: encrypted.authTag,
      scopes: params.scopes,
      expires_at: params.expiresAt,
      last_refreshed_at: new Date().toISOString(),
      revoked_at: null,
    },
    { onConflict: "social_account_id,provider" }
  );

  if (error) {
    return { ok: false, error: "Erro ao persistir token criptografado no cofre." };
  }
  return { ok: true };
}

export async function loadDecryptedIntegrationToken(params: {
  userId: string;
  socialAccountId: string;
  provider: "meta_instagram" | "whatsapp_cloud_api";
}): Promise<StoredTokenRecord | null> {
  const admin = createSupabaseAdminClient();
  const key = getEncryptionKey();
  if (!admin || !key) return null;

  const { data, error } = await admin
    .from("integration_tokens")
    .select(
      "id, encrypted_access_token, token_iv, token_auth_tag, scopes, expires_at, last_refreshed_at, revoked_at"
    )
    .eq("user_id", params.userId)
    .eq("social_account_id", params.socialAccountId)
    .eq("provider", params.provider)
    .is("revoked_at", null)
    .maybeSingle();

  if (error || !data) return null;

  try {
    const accessToken = decryptSecret(
      {
        ciphertext: data.encrypted_access_token,
        iv: data.token_iv,
        authTag: data.token_auth_tag,
      },
      key
    );
    return {
      id: data.id,
      accessToken,
      scopes: Array.isArray(data.scopes) ? data.scopes : [],
      expiresAt: data.expires_at,
      lastRefreshedAt: data.last_refreshed_at,
    };
  } catch {
    return null;
  }
}

export async function revokeIntegrationTokens(params: {
  userId: string;
  socialAccountId: string;
  provider: "meta_instagram" | "whatsapp_cloud_api";
}): Promise<{ ok: boolean }> {
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false };

  const { error } = await admin
    .from("integration_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("user_id", params.userId)
    .eq("social_account_id", params.socialAccountId)
    .eq("provider", params.provider);

  return { ok: !error };
}
