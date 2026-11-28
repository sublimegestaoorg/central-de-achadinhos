import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import {
  ApprovalCenter,
  type ApprovalJobItem,
  type ProductSelectItem,
} from "@/components/approval-center";
import { createSignedAssetUrl } from "@/lib/supabase/server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type {
  PublicationJobStatus,
  SocialChannel,
  SocialChannelType,
} from "@/types/database";

export const metadata: Metadata = {
  title: "Aprovações",
};

interface JobQueryRow {
  id: string;
  product_id: string;
  status: PublicationJobStatus;
  caption: string;
  template_name: string | null;
  scheduled_for: string | null;
  rejection_reason: string | null;
  created_at: string;
  media_urls: string[] | null;
  products: {
    title: string;
    description: string | null;
    price_confirmed: boolean;
    promo_price: number | null;
    original_price: number | null;
    discount_percent: number | null;
    coupon_code: string | null;
    marketplaces: { name: string; slug: string } | null;
  } | null;
  affiliate_links: { affiliate_url: string } | null;
  social_channels: { name: string; channel_type: SocialChannelType } | null;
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
        "id, product_id, status, caption, template_name, scheduled_for, rejection_reason, created_at, media_urls, products(title, description, price_confirmed, promo_price, original_price, discount_percent, coupon_code, marketplaces(name, slug)), affiliate_links(affiliate_url), social_channels(name, channel_type)"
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

  const rawJobs = (jobsRes.data ?? []) as unknown as JobQueryRow[];
  const jobs: ApprovalJobItem[] = await Promise.all(
    rawJobs.map(async (item) => {
      const firstMedia = Array.isArray(item.media_urls) ? item.media_urls[0] : null;
      const signedCreativeUrl = await createSignedAssetUrl("product-media", firstMedia);

      return {
        id: item.id,
        product_id: item.product_id,
        status: item.status,
        caption: item.caption,
        template_name: item.template_name,
        scheduled_for: item.scheduled_for,
        rejection_reason: item.rejection_reason,
        created_at: item.created_at,
        product_title: item.products?.title ?? "Produto",
        product_description: item.products?.description ?? null,
        product_price_confirmed: Boolean(item.products?.price_confirmed),
        product_promo_price: item.products?.promo_price ?? null,
        product_original_price: item.products?.original_price ?? null,
        product_discount_percent: item.products?.discount_percent ?? null,
        product_coupon_code: item.products?.coupon_code ?? null,
        marketplace_name: item.products?.marketplaces?.name ?? "Marketplace",
        marketplace_slug: item.products?.marketplaces?.slug ?? "other",
        affiliate_url: item.affiliate_links?.affiliate_url ?? null,
        channel_name: item.social_channels?.name ?? "Canal",
        channel_type: item.social_channels?.channel_type ?? null,
        signedCreativeUrl,
      };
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
        description="Aprovação humana obrigatória: aprove, rejeite, edite, gere novamente com IA ou salve para publicação futura."
      />
      <ApprovalCenter
        jobs={jobs}
        products={products}
        channels={(channelsRes.data ?? []) as SocialChannel[]}
      />
    </div>
  );
}
