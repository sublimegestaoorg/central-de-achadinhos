import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/primitives";
import { NewProductForm } from "@/components/new-product-form";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { AffiliateAccount, Marketplace, SocialChannel } from "@/types/database";

export const metadata: Metadata = {
  title: "Novo achadinho",
};

export default async function NewProductPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [marketplacesRes, accountsRes, channelsRes] = await Promise.all([
    supabase
      .from("marketplaces")
      .select("*")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("name", { ascending: true }),
    supabase
      .from("affiliate_accounts")
      .select("*")
      .eq("user_id", userId)
      .order("account_label", { ascending: true }),
    supabase
      .from("social_channels")
      .select("*")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("platform", { ascending: true }),
  ]);

  return (
    <div>
      <PageHeader
        title="Novo achadinho"
        description="Cadastre um novo produto, valide a URL pelo marketplace e registre seu link de afiliado."
        actions={
          <Link
            href="/produtos"
            className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
            Voltar para produtos
          </Link>
        }
      />

      <NewProductForm
        userId={userId}
        marketplaces={(marketplacesRes.data ?? []) as Marketplace[]}
        affiliateAccounts={(accountsRes.data ?? []) as AffiliateAccount[]}
        channels={(channelsRes.data ?? []) as SocialChannel[]}
      />
    </div>
  );
}
