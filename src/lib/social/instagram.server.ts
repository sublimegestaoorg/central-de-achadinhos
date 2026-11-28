import "server-only";
import { logEvent } from "@/lib/logger";
import type { PublicationMediaType } from "@/types/database";

export const META_GRAPH_VERSION = process.env.META_GRAPH_API_VERSION?.trim() || "v21.0";

export const REQUIRED_INSTAGRAM_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "pages_show_list",
  "pages_read_engagement",
] as const;

export const OPTIONAL_INSTAGRAM_SCOPES = ["business_management"] as const;

export interface MetaOAuthConfigCheck {
  ready: boolean;
  missingVars: string[];
  redirectUri: string;
}

export function checkInstagramOAuthConfig(): MetaOAuthConfigCheck {
  const missingVars: string[] = [];
  if (!process.env.META_APP_ID?.trim()) missingVars.push("META_APP_ID");
  if (!process.env.META_APP_SECRET?.trim()) missingVars.push("META_APP_SECRET");
  if (!process.env.TOKEN_ENCRYPTION_KEY?.trim()) missingVars.push("TOKEN_ENCRYPTION_KEY");
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    missingVars.push("SUPABASE_SERVICE_ROLE_KEY");
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000").replace(
    /\/+$/,
    ""
  );

  return {
    ready: missingVars.length === 0,
    missingVars,
    redirectUri: `${appUrl}/api/integrations/instagram/callback`,
  };
}

export function buildInstagramOAuthUrl(state: string): string {
  const appId = process.env.META_APP_ID?.trim() ?? "";
  const { redirectUri } = checkInstagramOAuthConfig();
  const scopes = [...REQUIRED_INSTAGRAM_SCOPES, ...OPTIONAL_INSTAGRAM_SCOPES].join(",");

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    scope: scopes,
    response_type: "code",
    state,
  });

  return `https://www.facebook.com/${META_GRAPH_VERSION}/dialog/oauth?${params.toString()}`;
}

export interface MetaTokenExchangeResult {
  accessToken: string;
  expiresInSeconds: number | null;
  expiresAt: string | null;
}

export async function exchangeInstagramOAuthCode(code: string): Promise<MetaTokenExchangeResult> {
  const appId = process.env.META_APP_ID?.trim() ?? "";
  const appSecret = process.env.META_APP_SECRET?.trim() ?? "";
  const { redirectUri } = checkInstagramOAuthConfig();

  // 1. Troca authorization code por short-lived token
  const shortUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`);
  shortUrl.searchParams.set("client_id", appId);
  shortUrl.searchParams.set("redirect_uri", redirectUri);
  shortUrl.searchParams.set("client_secret", appSecret);
  shortUrl.searchParams.set("code", code);

  const shortRes = await fetch(shortUrl.toString(), { cache: "no-store" });
  if (!shortRes.ok) {
    throw new Error(`Falha ao trocar código OAuth na Meta (HTTP ${shortRes.status}).`);
  }
  const shortData = (await shortRes.json()) as { access_token?: string; expires_in?: number };
  if (!shortData.access_token) {
    throw new Error("A Meta não retornou access_token na troca OAuth.");
  }

  // 2. Troca por long-lived token (até 60 dias) quando suportado
  const longUrl = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`);
  longUrl.searchParams.set("grant_type", "fb_exchange_token");
  longUrl.searchParams.set("client_id", appId);
  longUrl.searchParams.set("client_secret", appSecret);
  longUrl.searchParams.set("fb_exchange_token", shortData.access_token);

  const longRes = await fetch(longUrl.toString(), { cache: "no-store" });
  if (longRes.ok) {
    const longData = (await longRes.json()) as { access_token?: string; expires_in?: number };
    if (longData.access_token) {
      const expiresIn = typeof longData.expires_in === "number" ? longData.expires_in : null;
      return {
        accessToken: longData.access_token,
        expiresInSeconds: expiresIn,
        expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
      };
    }
  }

  const fallbackExpires = typeof shortData.expires_in === "number" ? shortData.expires_in : null;
  return {
    accessToken: shortData.access_token,
    expiresInSeconds: fallbackExpires,
    expiresAt: fallbackExpires
      ? new Date(Date.now() + fallbackExpires * 1000).toISOString()
      : null,
  };
}

export async function verifyPermissionsAndAccount(accessToken: string): Promise<{
  grantedScopes: string[];
  missingScopes: string[];
  account: {
    externalAccountId: string;
    facebookPageId: string;
    username: string | null;
    displayName: string | null;
    profilePictureUrl: string | null;
  } | null;
}> {
  const [permRes, pagesRes] = await Promise.all([
    fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/me/permissions?access_token=${encodeURIComponent(
        accessToken
      )}`,
      { cache: "no-store" }
    ),
    fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/me/accounts?fields=id,name,instagram_business_account{id,username,name,profile_picture_url}&access_token=${encodeURIComponent(
        accessToken
      )}`,
      { cache: "no-store" }
    ),
  ]);

  const grantedScopes: string[] = [];
  if (permRes.ok) {
    const permJson = (await permRes.json()) as {
      data?: Array<{ permission?: string; status?: string }>;
    };
    for (const row of permJson.data ?? []) {
      if (row.permission && row.status === "granted") {
        grantedScopes.push(row.permission);
      }
    }
  }

  const missingScopes = REQUIRED_INSTAGRAM_SCOPES.filter(
    (reqScope) => !grantedScopes.includes(reqScope)
  );

  let account: {
    externalAccountId: string;
    facebookPageId: string;
    username: string | null;
    displayName: string | null;
    profilePictureUrl: string | null;
  } | null = null;

  if (pagesRes.ok) {
    const pagesJson = (await pagesRes.json()) as {
      data?: Array<{
        id?: string;
        name?: string;
        instagram_business_account?: {
          id?: string;
          username?: string;
          name?: string;
          profile_picture_url?: string;
        };
      }>;
    };

    const pageWithIg = (pagesJson.data ?? []).find((p) => p.instagram_business_account?.id);
    if (pageWithIg?.id && pageWithIg.instagram_business_account?.id) {
      account = {
        externalAccountId: pageWithIg.instagram_business_account.id,
        facebookPageId: pageWithIg.id,
        username: pageWithIg.instagram_business_account.username ?? null,
        displayName:
          pageWithIg.instagram_business_account.name ?? pageWithIg.name ?? null,
        profilePictureUrl: pageWithIg.instagram_business_account.profile_picture_url ?? null,
      };
    }
  }

  return { grantedScopes, missingScopes, account };
}

export async function refreshInstagramLongLivedToken(
  currentAccessToken: string
): Promise<MetaTokenExchangeResult | null> {
  const appId = process.env.META_APP_ID?.trim() ?? "";
  const appSecret = process.env.META_APP_SECRET?.trim() ?? "";
  if (!appId || !appSecret) return null;

  const url = new URL(`https://graph.facebook.com/${META_GRAPH_VERSION}/oauth/access_token`);
  url.searchParams.set("grant_type", "fb_exchange_token");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("client_secret", appSecret);
  url.searchParams.set("fb_exchange_token", currentAccessToken);

  const res = await fetch(url.toString(), { cache: "no-store" });
  if (!res.ok) return null;

  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) return null;
  const expiresIn = typeof json.expires_in === "number" ? json.expires_in : null;

  return {
    accessToken: json.access_token,
    expiresInSeconds: expiresIn,
    expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : null,
  };
}

export interface InstagramPublishResult {
  ok: boolean;
  externalPostId?: string;
  containerId?: string;
  error?: string;
}

/**
 * Publica mídia real no Instagram Business via Meta Graph API (2 etapas: container -> media_publish).
 * Suporta Feed (imagem), Reels/Vídeo e Stories (quando suportado pela conta e permissões).
 * Nunca simula sucesso: só retorna ok=true quando a Meta devolve o ID publicado.
 */
export async function publishToInstagramGraphApi(params: {
  accessToken: string;
  igUserId: string;
  mediaType: PublicationMediaType;
  mediaUrl: string;
  caption: string;
}): Promise<InstagramPublishResult> {
  if (!params.mediaUrl || !params.mediaUrl.startsWith("https://")) {
    return {
      ok: false,
      error:
        "A Meta Graph API exige uma URL HTTPS acessível publicamente (ou URL assinada válida) para a mídia.",
    };
  }

  const form = new URLSearchParams();
  form.set("access_token", params.accessToken);

  if (params.mediaType === "story_image") {
    form.set("media_type", "STORIES");
    form.set("image_url", params.mediaUrl);
  } else if (params.mediaType === "story_video") {
    form.set("media_type", "STORIES");
    form.set("video_url", params.mediaUrl);
  } else if (params.mediaType === "reel" || params.mediaType === "video") {
    form.set("media_type", "REELS");
    form.set("video_url", params.mediaUrl);
    form.set("caption", params.caption);
  } else {
    form.set("image_url", params.mediaUrl);
    form.set("caption", params.caption);
  }

  try {
    // Etapa 1: Criar media container
    const createRes = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
        params.igUserId
      )}/media`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
        cache: "no-store",
      }
    );

    const createJson = (await createRes.json()) as {
      id?: string;
      error?: { message?: string; code?: number };
    };

    if (!createRes.ok || !createJson.id) {
      return {
        ok: false,
        error:
          createJson.error?.message ??
          `Meta Graph API rejeitou a criação de mídia (HTTP ${createRes.status}).`,
      };
    }

    const containerId = createJson.id;

    // Etapa 2: Para vídeos/Reels/Stories, aguardar processamento do container (até 5 verificações rápidas)
    if (
      params.mediaType === "video" ||
      params.mediaType === "reel" ||
      params.mediaType === "story_video"
    ) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const statusRes = await fetch(
          `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
            containerId
          )}?fields=status_code,status&access_token=${encodeURIComponent(params.accessToken)}`,
          { cache: "no-store" }
        );
        if (statusRes.ok) {
          const statusJson = (await statusRes.json()) as { status_code?: string };
          if (statusJson.status_code === "FINISHED") break;
          if (statusJson.status_code === "ERROR" || statusJson.status_code === "EXPIRED") {
            return {
              ok: false,
              containerId,
              error: `Container de vídeo rejeitado pela Meta (${statusJson.status_code}).`,
            };
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }
    }

    // Etapa 3: Publicar container
    const publishForm = new URLSearchParams();
    publishForm.set("creation_id", containerId);
    publishForm.set("access_token", params.accessToken);

    const publishRes = await fetch(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(
        params.igUserId
      )}/media_publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: publishForm,
        cache: "no-store",
      }
    );

    const publishJson = (await publishRes.json()) as {
      id?: string;
      error?: { message?: string };
    };

    if (!publishRes.ok || !publishJson.id) {
      return {
        ok: false,
        containerId,
        error:
          publishJson.error?.message ??
          `Falha ao publicar container ${containerId} na Meta Graph API (HTTP ${publishRes.status}).`,
      };
    }

    return {
      ok: true,
      containerId,
      externalPostId: publishJson.id,
    };
  } catch (err) {
    logEvent("error", "instagram_publish_exception", "Exceção ao publicar na Meta Graph API", {
      igUserId: params.igUserId,
      mediaType: params.mediaType,
      message: err instanceof Error ? err.message : "unknown",
    });
    return {
      ok: false,
      error: "Erro de comunicação com a Meta Graph API durante a publicação.",
    };
  }
}
