import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import {
  ApprovalCenter,
  type ApprovalJobItem,
  type ProductSelectItem,
} from "@/components/approval-center";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { PublicationJobStatus, SocialChannel } from "@/types/database";

export const metadata: Metadata = {
  title: "Central de aprovação",
};

interface JobQueryRow {
  id: string;
  status: PublicationJobStatus;
  caption: string;
  scheduled_for: string | null;
  rejection_reason: string | null;
  created_at: string;
  products: { title: string } | null;
  social_channels: { name: string } | null;
}

interface ProductOptionRow {
  id: string;
  title: string;
  affiliate_links: Array<{ id: string }> | null;
}

export default async function ApprovalPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [jobsRes, productsRes, channelsRes] = await Promise.all([
    supabase
      .from("publication_jobs")
      .select(
        "id, status, caption, scheduled_for, rejection_reason, created_at, products(title), social_channels(name)"
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("products")
      .select("id, title, affiliate_links(id)")
      .eq("user_id", userId)
      .neq("status", "archived")
      .order("created_at", { ascending: false }),
    supabase
      .from("social_channels")
      .select("*")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
  ]);

  const jobs: ApprovalJobItem[] = ((jobsRes.data ?? []) as unknown as JobQueryRow[]).map(
    (item) => ({
      id: item.id,
      status: item.status,
      caption: item.caption,
      scheduled_for: item.scheduled_for,
      rejection_reason: item.rejection_reason,
      created_at: item.created_at,
      product_title: item.products?.title ?? "Produto",
      channel_name: item.social_channels?.name ?? "Canal",
    })
  );

  const products: ProductSelectItem[] = (
    (productsRes.data ?? []) as unknown as ProductOptionRow[]
  ).map((p) => ({
    id: p.id,
    title: p.title,
    affiliate_link_id: p.affiliate_links?.[0]?.id ?? null,
  }));

  return (
    <div>
      <PageHeader
        title="Central de aprovação"
        description="Estrutura inicial de revisão humana: aprove, rejeite ou ajuste ofertas antes do agendamento e publicação."
      />
      <ApprovalCenter
        jobs={jobs}
        products={products}
        channels={(channelsRes.data ?? []) as SocialChannel[]}
      />
    </div>
  );
}
