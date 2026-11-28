import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { revokeIntegrationTokens } from "@/lib/security/vault.server";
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

  const { data: accounts } = await supabase
    .from("social_accounts")
    .select("id, username")
    .eq("user_id", user.id)
    .eq("platform", "instagram");

  for (const acc of accounts ?? []) {
    await revokeIntegrationTokens({
      userId: user.id,
      socialAccountId: acc.id,
      provider: "meta_instagram",
    });
  }

  await supabase
    .from("social_accounts")
    .update({
      connection_status: "disconnected",
      token_expires_at: null,
      last_verified_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .eq("platform", "instagram");

  await supabase
    .from("social_channels")
    .update({
      connection_status: "not_connected",
      social_account_id: null,
    })
    .eq("user_id", user.id)
    .eq("platform", "instagram");

  await recordAuditLog({
    userId: user.id,
    level: "audit",
    eventType: "instagram_disconnected",
    message: "Conta Instagram Business desconectada e tokens revogados no cofre.",
  });

  return NextResponse.json({
    ok: true,
    message: "Conta Instagram Business desconectada com segurança.",
  });
}
