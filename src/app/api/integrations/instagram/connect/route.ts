import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSignedOAuthState } from "@/lib/security/crypto";
import {
  buildInstagramOAuthUrl,
  checkInstagramOAuthConfig,
} from "@/lib/social/instagram.server";

export async function GET(request: NextRequest) {
  const { origin } = new URL(request.url);
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.redirect(`${origin}/login?setup=missing_env`);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(`${origin}/login?next=/canais/instagram`);
  }

  const config = checkInstagramOAuthConfig();
  if (!config.ready) {
    return NextResponse.redirect(
      `${origin}/canais/instagram?oauth_error=${encodeURIComponent(
        `Variáveis pendentes no backend: ${config.missingVars.join(", ")}`
      )}`
    );
  }

  const secret = process.env.TOKEN_ENCRYPTION_KEY!.trim();
  const state = createSignedOAuthState(
    {
      userId: user.id,
      nonce: crypto.randomBytes(16).toString("hex"),
      issuedAt: Date.now(),
    },
    secret
  );

  const authUrl = buildInstagramOAuthUrl(state);
  return NextResponse.redirect(authUrl);
}
