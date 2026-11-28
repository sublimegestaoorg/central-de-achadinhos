import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { SettingsManager } from "@/components/settings-manager";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";

export const metadata: Metadata = {
  title: "Configurações",
};

export default async function SettingsPage() {
  const { userId, userEmail, profile, brand } = await requireAuthenticatedWorkspace();

  return (
    <div>
      <PageHeader
        title="Configurações"
        description="Configure nome do perfil, logotipo, imagem de perfil, cores, tipografia e modelos de publicação."
      />
      <SettingsManager
        userId={userId}
        userEmail={userEmail}
        profile={profile}
        signedLogoUrl={brand.logoUrl}
        signedAvatarUrl={brand.avatarUrl}
      />
    </div>
  );
}
