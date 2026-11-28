import type { Metadata } from "next";
import Link from "next/link";
import { PlusCircle } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { ProductsManager, type ProductListItem } from "@/components/products-manager";
import { createSignedAssetUrl } from "@/lib/supabase/server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { Marketplace, ProductStatus } from "@/types/database";

export const metadata: Metadata = {
  title: "Produtos",
};

interface ProductQueryRow {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  original_url: string;
  image_url: string | null;
  original_price: number | null;
  promo_price: number | null;
  currency: string;
  coupon_code: string | null;
  status: ProductStatus;
  created_at: string;
  marketplace_id: string;
  marketplaces: { name: string } | null;
  affiliate_links: Array<{ affiliate_url: string; clicks_count: number }> | null;
}

export default async function ProductsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [productsRes, marketplacesRes] = await Promise.all([
    supabase
      .from("products")
      .select(
        "id, title, description, category, original_url, image_url, original_price, promo_price, currency, coupon_code, status, created_at, marketplace_id, marketplaces(name), affiliate_links(affiliate_url, clicks_count)"
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("marketplaces")
      .select("*")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
  ]);

  const rawProducts = (productsRes.data ?? []) as unknown as ProductQueryRow[];
  const products: ProductListItem[] = await Promise.all(
    rawProducts.map(async (item) => {
      const signedImageUrl = await createSignedAssetUrl("product-media", item.image_url);
      const firstLink = item.affiliate_links?.[0];
      const totalClicks = (item.affiliate_links ?? []).reduce(
        (acc, link) => acc + Number(link.clicks_count ?? 0),
        0
      );

      return {
        id: item.id,
        title: item.title,
        description: item.description,
        category: item.category,
        original_url: item.original_url,
        signedImageUrl,
        original_price: item.original_price,
        promo_price: item.promo_price,
        currency: item.currency,
        coupon_code: item.coupon_code,
        status: item.status,
        created_at: item.created_at,
        marketplace_id: item.marketplace_id,
        marketplace_name: item.marketplaces?.name ?? "Marketplace",
        affiliate_url: firstLink?.affiliate_url ?? null,
        clicks_count: totalClicks,
      };
    })
  );

  const marketplaces = (marketplacesRes.data ?? []) as Marketplace[];

  return (
    <div>
      <PageHeader
        title="Produtos"
        description="Catálogo completo de achadinhos cadastrados e seus links de afiliado."
        actions={
          <Link
            href="/produtos/novo"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground shadow-sm transition hover:opacity-90"
          >
            <PlusCircle className="h-4 w-4" />
            Novo achadinho
          </Link>
        }
      />
      <ProductsManager products={products} marketplaces={marketplaces} />
    </div>
  );
}
