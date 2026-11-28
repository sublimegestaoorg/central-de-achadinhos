import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  loadDecryptedIntegrationToken,
  saveEncryptedIntegrationToken,
} from "@/lib/security/vault.server";
import {
  refreshInstagramLongLivedToken,
  verifyPermissionsAndAccount,
} from "@/lib/social/instagram.server";
import { recordAuditLog } from "@/lib/supabase/workspace";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "Supabase não configurado." }, { status: 503 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "Não autenticado." }, { status: 401 });
  }

  const { data: account } = await supabase
    .from("social_accounts")
    .select("*")
    .eq("user_id", user.id)
    .eq("platform", "instagram")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!account) {
    return NextResponse.json(
      { ok: false, message: "Nenhuma conta Instagram Business conectada." },
      { status: 404 }
    );
  }

  const tokenRecord = await loadDecryptedIntegrationToken({
    userId: user.id,
    socialAccountId: account.id,
    provider: "meta_instagram",
  });

  if (!tokenRecord) {
    await supabase
      .from("social_accounts")
      .update({ connection_status: "disconnected" })
      .eq("id", account.id);
    return NextResponse.json(
      { ok: false, message: "Token não encontrado no cofre. Conecte a conta novamente." },
      { status: 401 }
    );
  }

  let activeToken = tokenRecord.accessToken;
  let expiresAt = tokenRecord.expiresAt;

  // Tenta renovar token de longa duração quando suportado
  const refreshed = await refreshInstagramLongLivedToken(activeToken);
  if (refreshed) {
    activeToken = refreshed.accessToken;
    expiresAt = refreshed.expiresAt;
  }

  const inspection = await verifyPermissionsAndAccount(activeToken);
  const nextStatus = !inspection.account
    ? "error"
    : inspection.missingScopes.length > 0
      ? "insufficient_permissions"
      : "connected";

  if (refreshed) {
    await saveEncryptedIntegrationToken({
      userId: user.id,
      socialAccountId: account.id,
      provider: "meta_instagram",
      accessToken: activeToken,
      scopes: inspection.grantedScopes,
      expiresAt,
    });
  }

  await supabase
    .from("social_accounts")
    .update({
      granted_scopes: inspection.grantedScopes,
      missing_scopes: inspection.missingScopes,
      connection_status: nextStatus,
      token_expires_at: expiresAt,
      last_verified_at: new Date().toISOString(),
    })
    .eq("id", account.id);

  await supabase
    .from("social_channels")
    .update({
      connection_status: nextStatus === "connected" ? "connected" : "error",
      last_verified_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .eq("platform", "instagram");

  await recordAuditLog({
    userId: user.id,
    level: "audit",
    eventType: "instagram_token_verified",
    message: `Verificação da conta Instagram concluída (${nextStatus})${refreshed ? " com renovação de token" : ""}.`,
  });

  return NextResponse.json({
    ok: nextStatus === "connected",
    status: nextStatus,
    refreshed: Boolean(refreshed),
    grantedScopes: inspection.grantedScopes,
    missingScopes: inspection.missingScopes,
    message:
      nextStatus === "connected"
        ? "Conexão e permissões verificadas com sucesso."
        : `Atenção: status atual "${nextStatus}". Permissões pendentes: ${inspection.missingScopes.join(", ") || "verificar vinculação Business"}.`,
  });
}
