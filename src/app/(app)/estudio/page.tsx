import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { CreativeStudio, type StudioProductItem } from "@/components/creative-studio";
import { createSignedAssetUrl } from "@/lib/supabase/server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { ProductContent, SocialChannel } from "@/types/database";

export const metadata: Metadata = {
  title: "Estúdio de criação",
};

interface StudioProductQueryRow {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  image_url: string | null;
  original_price: number | null;
  promo_price: number | null;
  discount_percent: number | null;
  price_confirmed: boolean;
  image_permission_confirmed: boolean;
  currency: string;
  coupon_code: string | null;
  marketplaces: { name: string; slug: string } | null;
  affiliate_links: Array<{ id: string; affiliate_url: string }> | null;
}

export default async function StudioPage({
  searchParams,
}: {
  searchParams: Promise<{ product?: string }>;
}) {
  const params = await searchParams;
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [productsRes, channelsRes, contentsRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, title, description, category, image_url, original_price, promo_price, discount_percent, price_confirmed, image_permission_confirmed, currency, coupon_code, marketplaces(name, slug), affiliate_links(id, affiliate_url)"
      )
      .eq("user_id", userId)
      .neq("status", "archived")
      .order("created_at", { ascending: false }),
    supabase
      .from("social_channels")
      .select("*")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("platform", { ascending: true }),
    supabase
      .from("product_contents")
      .select("*")
      .eq("user_id", userId)
      .order("version_number", { ascending: false }),
  ]);

  const rawProducts = (productsRes.data ?? []) as unknown as StudioProductQueryRow[];
  const products: StudioProductItem[] = await Promise.all(
    rawProducts.map(async (item) => ({
      id: item.id,
      title: item.title,
      description: item.description,
      category: item.category,
      original_price: item.original_price,
      promo_price: item.promo_price,
      discount_percent: item.discount_percent,
      price_confirmed: Boolean(item.price_confirmed),
      image_permission_confirmed: Boolean(item.image_permission_confirmed),
      signedImageUrl: await createSignedAssetUrl("product-media", item.image_url),
      currency: item.currency,
      coupon_code: item.coupon_code,
      marketplace_name: item.marketplaces?.name ?? "Marketplace",
      marketplace_slug: item.marketplaces?.slug ?? "other",
      affiliate_link_id: item.affiliate_links?.[0]?.id ?? null,
      affiliate_url: item.affiliate_links?.[0]?.affiliate_url ?? null,
    }))
  );

  return (
    <div>
      <PageHeader
        title="Estúdio de criação"
        description="Crie artes de divulgação (Feed, Stories e Status) com sua identidade visual e gere versões de conteúdo com IA."
      />
      <CreativeStudio
        userId={userId}
        products={products}
        channels={(channelsRes.data ?? []) as SocialChannel[]}
        existingContents={(contentsRes.data ?? []) as ProductContent[]}
        initialProductId={params.product ?? null}
      />
    </div>
  );
}
