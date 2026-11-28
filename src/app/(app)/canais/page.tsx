import type { Metadata } from "next";
import Link from "next/link";
import { Instagram, MessageCircle } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { ChannelsManager } from "@/components/channels-manager";
import { getServerEnvStatus } from "@/lib/env.server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { SocialAccount, SocialChannel } from "@/types/database";

export const metadata: Metadata = {
  title: "Canais conectados",
};

export default async function ChannelsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();
  const envStatus = getServerEnvStatus();

  const [channelsRes, accountsRes] = await Promise.all([
    supabase
      .from("social_channels")
      .select("*")
      .eq("user_id", userId)
      .order("platform", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("social_accounts")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false }),
  ]);

  const igAccount = ((accountsRes.data ?? []) as SocialAccount[]).find(
    (a) => a.platform === "instagram"
  );

  return (
    <div>
      <PageHeader
        title="Canais conectados"
        description="Gerencie a conexão oficial do Instagram Business (Meta API) e o fluxo assistido do WhatsApp Business."
        actions={
          <>
            <Link
              href="/canais/instagram"
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground shadow-sm transition hover:opacity-90"
            >
              <Instagram className="h-4 w-4" />
              {igAccount?.connection_status === "connected"
                ? `Instagram (@${igAccount.username ?? "conectado"})`
                : "Configurar Instagram OAuth"}
            </Link>
            <Link
              href="/canais/whatsapp"
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              <MessageCircle className="h-4 w-4 text-emerald-700" />
              Compartilhar no WhatsApp
            </Link>
          </>
        }
      />
      <ChannelsManager
        channels={(channelsRes.data ?? []) as SocialChannel[]}
        metaEnvReady={envStatus.configuredIntegrations.metaGraphApi}
        whatsappEnvReady={envStatus.configuredIntegrations.whatsappCloudApi}
      />
    </div>
  );
}
