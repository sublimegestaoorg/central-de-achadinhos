import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { verifySignedOAuthState } from "@/lib/security/crypto";
import { saveEncryptedIntegrationToken } from "@/lib/security/vault.server";
import {
  exchangeInstagramOAuthCode,
  verifyPermissionsAndAccount,
} from "@/lib/social/instagram.server";
import { recordAuditLog } from "@/lib/supabase/workspace";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const metaError = searchParams.get("error_description") ?? searchParams.get("error");

  const redirectWithError = (message: string) =>
    NextResponse.redirect(
      `${origin}/canais/instagram?oauth_error=${encodeURIComponent(message)}`
    );

  if (metaError) {
    return redirectWithError(`Autorização cancelada ou rejeitada pela Meta: ${metaError}`);
  }

  if (!code || !state) {
    return redirectWithError("Retorno OAuth incompleto da Meta.");
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return redirectWithError("Supabase não configurado.");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(`${origin}/login?next=/canais/instagram`);
  }

  const secret = process.env.TOKEN_ENCRYPTION_KEY?.trim() ?? "";
  const stateCheck = verifySignedOAuthState(state, secret);
  if (!stateCheck.valid || stateCheck.userId !== user.id) {
    return redirectWithError(
      stateCheck.reason ?? "Validação anti-CSRF (state) do OAuth falhou."
    );
  }

  try {
    const tokenResult = await exchangeInstagramOAuthCode(code);
    const inspection = await verifyPermissionsAndAccount(tokenResult.accessToken);

    if (!inspection.account) {
      await recordAuditLog({
        userId: user.id,
        level: "warning",
        eventType: "instagram_oauth_no_business_account",
        message:
          "Autenticação Meta concluída, mas nenhuma conta Instagram Business vinculada a uma Página do Facebook foi encontrada.",
      });
      return redirectWithError(
        "Nenhuma conta Instagram Business vinculada a uma Página do Facebook foi localizada nesta conta Meta."
      );
    }

    const connectionStatus =
      inspection.missingScopes.length > 0 ? "insufficient_permissions" : "connected";

    const { data: savedAccount, error: accError } = await supabase
      .from("social_accounts")
      .upsert(
        {
          user_id: user.id,
          platform: "instagram",
          external_account_id: inspection.account.externalAccountId,
          facebook_page_id: inspection.account.facebookPageId,
          username: inspection.account.username,
          display_name: inspection.account.displayName,
          profile_picture_url: inspection.account.profilePictureUrl,
          account_type: "business",
          granted_scopes: inspection.grantedScopes,
          missing_scopes: inspection.missingScopes,
          connection_status: connectionStatus,
          token_expires_at: tokenResult.expiresAt,
          last_verified_at: new Date().toISOString(),
        },
        { onConflict: "user_id,platform,external_account_id" }
      )
      .select("id")
      .single();

    if (accError || !savedAccount) {
      return redirectWithError("Erro ao salvar metadados da conta Instagram no banco.");
    }

    const vaultRes = await saveEncryptedIntegrationToken({
      userId: user.id,
      socialAccountId: savedAccount.id,
      provider: "meta_instagram",
      accessToken: tokenResult.accessToken,
      scopes: inspection.grantedScopes,
      expiresAt: tokenResult.expiresAt,
    });

    if (!vaultRes.ok) {
      return redirectWithError(
        vaultRes.error ?? "Erro ao salvar token criptografado no cofre do backend."
      );
    }

    // Atualiza canais Instagram (Feed e Stories) do usuário com o status real
    await supabase
      .from("social_channels")
      .update({
        social_account_id: savedAccount.id,
        handle_or_identifier: inspection.account.username
          ? `@${inspection.account.username}`
          : inspection.account.externalAccountId,
        connection_status: connectionStatus === "connected" ? "connected" : "error",
        last_verified_at: new Date().toISOString(),
      })
      .eq("user_id", user.id)
      .eq("platform", "instagram");

    await recordAuditLog({
      userId: user.id,
      level: "audit",
      eventType: "instagram_oauth_connected",
      message: `Conta Instagram Business @${inspection.account.username ?? inspection.account.externalAccountId} conectada (${connectionStatus}).`,
      payload: {
        social_account_id: savedAccount.id,
        missing_scopes: inspection.missingScopes,
      },
    });

    return NextResponse.redirect(`${origin}/canais/instagram?oauth_success=1`);
  } catch (err) {
    return redirectWithError(
      err instanceof Error ? err.message : "Erro ao concluir OAuth da Meta."
    );
  }
}
