import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { InstagramConnectManager } from "@/components/instagram-connect-manager";
import { checkInstagramOAuthConfig } from "@/lib/social/instagram.server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { SocialAccount } from "@/types/database";

export const metadata: Metadata = {
  title: "Configuração Instagram Business",
};

export default async function InstagramSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ oauth_error?: string; oauth_success?: string }>;
}) {
  const params = await searchParams;
  const { supabase, userId } = await requireAuthenticatedWorkspace();
  const oauthConfig = checkInstagramOAuthConfig();

  const { data } = await supabase
    .from("social_accounts")
    .select("*")
    .eq("user_id", userId)
    .eq("platform", "instagram")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <div>
      <PageHeader
        title="Instagram Business (Meta API Oficial)"
        description="Conecte, verifique permissões, renove tokens com segurança no backend e desconecte sua conta oficial."
        actions={
          <Link
            href="/canais"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para Canais
          </Link>
        }
      />

      <InstagramConnectManager
        account={(data as SocialAccount | null) ?? null}
        oauthReady={oauthConfig.ready}
        missingEnvVars={oauthConfig.missingVars}
        redirectUri={oauthConfig.redirectUri}
        oauthError={params.oauth_error ?? null}
        oauthSuccess={params.oauth_success === "1"}
      />
    </div>
  );
}
