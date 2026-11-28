import "server-only";
import { META_GRAPH_VERSION } from "@/lib/social/instagram.server";
import { loadDecryptedIntegrationToken } from "@/lib/security/vault.server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function syncOfficialInstagramInsightsForUser(userId: string): Promise<{
  ok: boolean;
  syncedCount: number;
  message: string;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { ok: false, syncedCount: 0, message: "Supabase não configurado." };
  }

  const { data: account } = await supabase
    .from("social_accounts")
    .select("id, connection_status")
    .eq("user_id", userId)
    .eq("platform", "instagram")
    .eq("connection_status", "connected")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!account) {
    return {
      ok: false,
      syncedCount: 0,
      message:
        "Conta Instagram Business não conectada. Conecte em /canais/instagram para sincronizar métricas oficiais ou registre métricas manualmente.",
    };
  }

  const token = await loadDecryptedIntegrationToken({
    userId,
    socialAccountId: account.id,
    provider: "meta_instagram",
  });

  if (!token) {
    return {
      ok: false,
      syncedCount: 0,
      message: "Token OAuth não disponível no cofre do backend. Reconecte o Instagram.",
    };
  }

  const { data: publishedJobs } = await supabase
    .from("publication_jobs")
    .select("id, social_channel_id, external_post_id, media_type, published_at")
    .eq("user_id", userId)
    .eq("status", "published")
    .not("external_post_id", "is", null)
    .order("published_at", { ascending: false })
    .limit(20);

  if (!publishedJobs || publishedJobs.length === 0) {
    return {
      ok: true,
      syncedCount: 0,
      message: "Nenhuma publicação concluída no Instagram com ID oficial encontrada para sincronizar.",
    };
  }

  let syncedCount = 0;

  for (const job of publishedJobs) {
    if (!job.external_post_id || job.external_post_id.startsWith("whatsapp_")) continue;

    try {
      const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
        job.external_post_id
      )}/insights?metric=reach,impressions,likes,comments,shares,saved&access_token=${encodeURIComponent(
        token.accessToken
      )}`;

      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) continue;

      const json = (await res.json()) as {
        data?: Array<{ name?: string; values?: Array<{ value?: number }> }>;
      };

      const metricVal = (name: string): number | null => {
        const entry = (json.data ?? []).find((m) => m.name === name);
        const val = entry?.values?.[0]?.value;
        return typeof val === "number" ? val : null;
      };

      const formatKey =
        job.media_type === "story_image" || job.media_type === "story_video"
          ? "instagram_stories"
          : job.media_type === "reel" || job.media_type === "video"
            ? "instagram_reels"
            : "instagram_feed";

      await supabase.from("channel_insights").insert({
        user_id: userId,
        social_channel_id: job.social_channel_id,
        publication_job_id: job.id,
        format_key: formatKey,
        metric_date: (job.published_at ?? new Date().toISOString()).slice(0, 10),
        reach: metricVal("reach"),
        impressions: metricVal("impressions"),
        likes: metricVal("likes"),
        comments: metricVal("comments"),
        shares: metricVal("shares"),
        saves: metricVal("saved"),
        metric_origin: "platform_api",
        synced_at: new Date().toISOString(),
      });

      syncedCount += 1;
    } catch {
      // Continua nos demais posts
    }
  }

  return {
    ok: true,
    syncedCount,
    message:
      syncedCount > 0
        ? `${syncedCount} publicação(ões) sincronizadas via Meta Graph API oficial.`
        : "Nenhuma métrica retornada pela Meta para as publicações verificadas.",
  };
}
