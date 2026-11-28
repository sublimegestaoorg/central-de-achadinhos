import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { AffiliateAccountsManager } from "@/components/affiliate-accounts-manager";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { AffiliateAccount, Marketplace } from "@/types/database";

export const metadata: Metadata = {
  title: "Contas de afiliados",
};

export default async function AffiliateAccountsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [accountsRes, marketplacesRes] = await Promise.all([
    supabase
      .from("affiliate_accounts")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("marketplaces")
      .select("*")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
  ]);

  return (
    <div>
      <PageHeader
        title="Contas de afiliados"
        description="Gerencie suas tags e contas de afiliado vinculadas ao Mercado Livre, Shopee e Amazon."
      />
      <AffiliateAccountsManager
        accounts={(accountsRes.data ?? []) as AffiliateAccount[]}
        marketplaces={(marketplacesRes.data ?? []) as Marketplace[]}
      />
    </div>
  );
}
