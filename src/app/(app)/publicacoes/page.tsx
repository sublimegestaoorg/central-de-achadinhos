import type { Metadata } from "next";
import Link from "next/link";
import { PlusCircle } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import {
  PublicationsHub,
  type PublicationHubJob,
  type PublicationHubLog,
} from "@/components/publications-hub";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { PublicationJobStatus, SocialPlatform } from "@/types/database";

export const metadata: Metadata = {
  title: "Central de publicações",
};

interface JobRow {
  id: string;
  status: PublicationJobStatus;
  caption: string;
  media_type: string;
  scheduled_for: string | null;
  published_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  external_post_id: string | null;
  error_message: string | null;
  created_at: string;
  product_id: string;
  social_channel_id: string;
  products: {
    title: string;
    marketplace_id: string;
    marketplaces: { name: string } | null;
  } | null;
  social_channels: { name: string; platform: SocialPlatform } | null;
  scheduled_publications: Array<{ attempt_count: number; max_attempts: number }> | null;
}

export default async function PublicationsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [jobsRes, logsRes, marketplacesRes, channelsRes] = await Promise.all([
    supabase
      .from("publication_jobs")
      .select(
        "id, status, caption, media_type, scheduled_for, published_at, approved_by, approved_at, external_post_id, error_message, created_at, product_id, social_channel_id, products(title, marketplace_id, marketplaces(name)), social_channels(name, platform), scheduled_publications(attempt_count, max_attempts)"
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("publication_logs")
      .select("id, level, event_type, message, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("marketplaces")
      .select("id, name")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
    supabase
      .from("social_channels")
      .select("id, name")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
  ]);

  const jobs: PublicationHubJob[] = ((jobsRes.data ?? []) as unknown as JobRow[]).map((row) => {
    const latestSchedule = row.scheduled_publications?.[0];
    return {
      id: row.id,
      status: row.status,
      caption: row.caption,
      media_type: row.media_type ?? "image",
      scheduled_for: row.scheduled_for,
      published_at: row.published_at,
      approved_by: row.approved_by,
      approved_at: row.approved_at,
      external_post_id: row.external_post_id,
      error_message: row.error_message,
      created_at: row.created_at,
      product_id: row.product_id,
      product_title: row.products?.title ?? "Produto",
      marketplace_id: row.products?.marketplace_id ?? "",
      marketplace_name: row.products?.marketplaces?.name ?? "Marketplace",
      channel_id: row.social_channel_id,
      channel_name: row.social_channels?.name ?? "Canal",
      channel_platform: row.social_channels?.platform ?? "instagram",
      attempt_count: latestSchedule?.attempt_count ?? 0,
      max_attempts: latestSchedule?.max_attempts ?? 3,
    };
  });

  return (
    <div>
      <PageHeader
        title="Central de publicações"
        description="Gerencie fila persistente, publicações aprovadas, agendamentos (America/Sao_Paulo), histórico e reprocessamento."
        actions={
          <Link
            href="/estudio"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground shadow-sm transition hover:opacity-90"
          >
            <PlusCircle className="h-4 w-4" />
            Criar no Estúdio
          </Link>
        }
      />

      <PublicationsHub
        jobs={jobs}
        logs={(logsRes.data ?? []) as PublicationHubLog[]}
        marketplaces={(marketplacesRes.data ?? []) as Array<{ id: string; name: string }>}
        channels={(channelsRes.data ?? []) as Array<{ id: string; name: string }>}
      />
    </div>
  );
}
