import "server-only";
import { redirect } from "next/navigation";
import { createSignedAssetUrl, createSupabaseServerClient } from "@/lib/supabase/server";
import { profileToBrandConfig, type BrandConfig } from "@/lib/brand";
import { logEvent } from "@/lib/logger";
import type { LogLevel, Profile } from "@/types/database";

export interface AuthenticatedWorkspace {
  supabase: NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;
  userId: string;
  userEmail: string;
  profile: Profile | null;
  brand: BrandConfig;
}

export async function requireAuthenticatedWorkspace(): Promise<AuthenticatedWorkspace> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    redirect("/login?setup=missing_env");
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  let { data: profileData } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  // Garante inicialização idempotente (perfil, 3 marketplaces, regras e canais)
  // caso o usuário tenha sido criado antes do trigger de bootstrap.
  if (!profileData) {
    const { error: rpcError } = await supabase.rpc("bootstrap_user_workspace");
    if (rpcError) {
      logEvent("warning", "workspace_bootstrap_rpc_failed", "Falha ao executar bootstrap_user_workspace", {
        userId: user.id,
        code: rpcError.code,
      });
    } else {
      const refetch = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .maybeSingle();
      profileData = refetch.data;
    }
  }

  const profile = (profileData as Profile | null) ?? null;
  const [signedLogoUrl, signedAvatarUrl] = await Promise.all([
    createSignedAssetUrl("brand-assets", profile?.logo_url),
    createSignedAssetUrl("brand-assets", profile?.avatar_url),
  ]);

  const brand = profileToBrandConfig(profile, signedLogoUrl, signedAvatarUrl);

  return {
    supabase,
    userId: user.id,
    userEmail: user.email ?? "",
    profile,
    brand,
  };
}

export async function recordAuditLog(params: {
  userId: string;
  level: LogLevel;
  eventType: string;
  message: string;
  publicationJobId?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return;

  const { error } = await supabase.from("publication_logs").insert({
    user_id: params.userId,
    publication_job_id: params.publicationJobId ?? null,
    level: params.level,
    event_type: params.eventType,
    message: params.message,
    payload: params.payload ?? {},
  });

  if (error) {
    logEvent("error", "audit_log_insert_failed", "Não foi possível gravar log de auditoria", {
      eventType: params.eventType,
      code: error.code,
    });
  }
}
