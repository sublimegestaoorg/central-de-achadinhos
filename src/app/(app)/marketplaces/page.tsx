import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/primitives";
import { MarketplacesManager } from "@/components/marketplaces-manager";
import { getServerEnvStatus } from "@/lib/env.server";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { ComplianceRule, Marketplace } from "@/types/database";

export const metadata: Metadata = {
  title: "Marketplaces",
};

export default async function MarketplacesPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();
  const envStatus = getServerEnvStatus();

  const [marketplacesRes, rulesRes] = await Promise.all([
    supabase
      .from("marketplaces")
      .select("*")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
    supabase
      .from("compliance_rules")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
  ]);

  return (
    <div>
      <PageHeader
        title="Marketplaces"
        description="Mercado Livre, Shopee e Amazon configurados com regras de conformidade e adaptadores preparados para integração oficial."
      />
      <MarketplacesManager
        marketplaces={(marketplacesRes.data ?? []) as Marketplace[]}
        rules={(rulesRes.data ?? []) as ComplianceRule[]}
        backendConfiguredMap={envStatus.configuredIntegrations}
      />
    </div>
  );
}
