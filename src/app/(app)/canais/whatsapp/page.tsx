import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import {
  WhatsAppShareManager,
  type WhatsAppApprovedJobItem,
} from "@/components/whatsapp-share-manager";
import { getServerEnvStatus } from "@/lib/env.server";
import { createSignedAssetUrl } from "@/lib/supabase/server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { WhatsAppShareState } from "@/types/database";

export const metadata: Metadata = {
  title: "Compartilhamento WhatsApp Business",
};

interface ApprovedJobRow {
  id: string;
  caption: string;
  status: string;
  media_urls: string[] | null;
  whatsapp_share_state: WhatsAppShareState | null;
  whatsapp_shared_at: string | null;
  products: {
    title: string;
    image_url: string | null;
    marketplaces: { name: string } | null;
  } | null;
  affiliate_links: { affiliate_url: string } | null;
}

export default async function WhatsAppPage({
  searchParams,
}: {
  searchParams: Promise<{ job?: string }>;
}) {
  const params = await searchParams;
  const { supabase, userId } = await requireAuthenticatedWorkspace();
  const envStatus = getServerEnvStatus();

  const { data } = await supabase
    .from("publication_jobs")
    .select(
      "id, caption, status, media_urls, whatsapp_share_state, whatsapp_shared_at, products(title, image_url, marketplaces(name)), affiliate_links(affiliate_url)"
    )
    .eq("user_id", userId)
    .not("approved_by", "is", null)
    .in("status", ["approved", "scheduled", "published"])
    .order("updated_at", { ascending: false });

  const rawRows = (data ?? []) as unknown as ApprovedJobRow[];
  const approvedJobs: WhatsAppApprovedJobItem[] = await Promise.all(
    rawRows.map(async (row) => {
      const mediaPath =
        (Array.isArray(row.media_urls) ? row.media_urls[0] : null) ??
        row.products?.image_url ??
        null;
      const signedMediaUrl = await createSignedAssetUrl("product-media", mediaPath);
      return {
        id: row.id,
        product_title: row.products?.title ?? "Oferta",
        marketplace_name: row.products?.marketplaces?.name ?? "Marketplace",
        caption: row.caption,
        affiliate_url: row.affiliate_links?.affiliate_url ?? null,
        signedMediaUrl,
        status: row.status,
        whatsapp_share_state: row.whatsapp_share_state,
        whatsapp_shared_at: row.whatsapp_shared_at,
      };
    })
  );

  return (
    <div>
      <PageHeader
        title="WhatsApp Business — Compartilhamento Assistido"
        description="Prepare imagem e texto para Status, Grupos e mensagens individuais com registro de confirmação (sem automações não oficiais)."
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

      <WhatsAppShareManager
        approvedJobs={approvedJobs}
        cloudApiReady={envStatus.configuredIntegrations.whatsappCloudApi}
        initialJobId={params.job ?? null}
      />
    </div>
  );
}
