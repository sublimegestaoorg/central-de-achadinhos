import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { ChannelsManager } from "@/components/channels-manager";
import { getServerEnvStatus } from "@/lib/env.server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { SocialChannel } from "@/types/database";

export const metadata: Metadata = {
  title: "Canais de publicação",
};

export default async function ChannelsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();
  const envStatus = getServerEnvStatus();

  const { data } = await supabase
    .from("social_channels")
    .select("*")
    .eq("user_id", userId)
    .order("platform", { ascending: true })
    .order("name", { ascending: true });

  return (
    <div>
      <PageHeader
        title="Canais de publicação"
        description="Configure Instagram Business (Feed e Stories) e WhatsApp Business (Status, Grupos e API oficial)."
      />
      <ChannelsManager
        channels={(data ?? []) as SocialChannel[]}
        metaEnvReady={envStatus.configuredIntegrations.metaGraphApi}
        whatsappEnvReady={envStatus.configuredIntegrations.whatsappCloudApi}
      />
    </div>
  );
}
