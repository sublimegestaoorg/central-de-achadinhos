import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { CreativeStudio, type StudioProductItem } from "@/components/creative-studio";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { SocialChannel } from "@/types/database";

export const metadata: Metadata = {
  title: "Estúdio de criação",
};

interface StudioProductQueryRow {
  id: string;
  title: string;
  original_price: number | null;
  promo_price: number | null;
  currency: string;
  coupon_code: string | null;
  marketplaces: { name: string } | null;
  affiliate_links: Array<{ id: string; affiliate_url: string }> | null;
}

export default async function StudioPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [productsRes, channelsRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, title, original_price, promo_price, currency, coupon_code, marketplaces(name), affiliate_links(id, affiliate_url)"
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
  ]);

  const products: StudioProductItem[] = (
    (productsRes.data ?? []) as unknown as StudioProductQueryRow[]
  ).map((item) => ({
    id: item.id,
    title: item.title,
    original_price: item.original_price,
    promo_price: item.promo_price,
    currency: item.currency,
    coupon_code: item.coupon_code,
    marketplace_name: item.marketplaces?.name ?? "Marketplace",
    affiliate_link_id: item.affiliate_links?.[0]?.id ?? null,
    affiliate_url: item.affiliate_links?.[0]?.affiliate_url ?? null,
  }));

  return (
    <div>
      <PageHeader
        title="Estúdio de criação"
        description="Monte legendas e textos promocionais com seus modelos oficiais e envie diretamente para Aprovações."
      />
      <CreativeStudio
        products={products}
        channels={(channelsRes.data ?? []) as SocialChannel[]}
      />
    </div>
  );
}
