import type { Metadata } from "next";
import Link from "next/link";
import { Radar, ShieldCheck, Store, PlusCircle } from "lucide-react";
import {
  Alert,
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
} from "@/components/ui/primitives";
import { getServerEnvStatus } from "@/lib/env.server";
import { getMarketplaceAdapter } from "@/lib/marketplaces/adapters";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { Marketplace } from "@/types/database";

export const metadata: Metadata = {
  title: "Radar de ofertas",
};

export default async function RadarPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();
  const envStatus = getServerEnvStatus();

  const [marketplacesRes, productsRes, rulesRes] = await Promise.all([
    supabase
      .from("marketplaces")
      .select("*")
      .eq("user_id", userId)
      .order("name", { ascending: true }),
    supabase
      .from("products")
      .select("id, marketplace_id, status")
      .eq("user_id", userId),
    supabase
      .from("compliance_rules")
      .select("id, marketplace_id, is_active")
      .eq("user_id", userId)
      .eq("is_active", true),
  ]);

  const marketplaces = (marketplacesRes.data ?? []) as Marketplace[];
  const products = (productsRes.data ?? []) as Array<{
    id: string;
    marketplace_id: string;
    status: string;
  }>;
  const rules = (rulesRes.data ?? []) as Array<{
    id: string;
    marketplace_id: string;
    is_active: boolean;
  }>;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Radar de ofertas"
        description="Monitoramento estruturado dos três marketplaces autorizados (Mercado Livre, Shopee e Amazon) sem scraping indiscriminado."
        actions={
          <Link
            href="/produtos/novo"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground shadow-sm transition hover:opacity-90"
          >
            <PlusCircle className="h-4 w-4" />
            Cadastrar achadinho manual
          </Link>
        }
      />

      <Alert tone="info" title="Estrutura da Fase 1 — Integrações oficiais na Fase 2">
        O Radar de ofertas está preparado para consultar fontes autorizadas e APIs oficiais de
        Mercado Livre, Shopee e Amazon nas próximas fases. Nenhuma oferta fictícia é exibida e
        nenhum scraping não autorizado é executado.
      </Alert>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {marketplaces.map((mkt) => {
          const adapter = getMarketplaceAdapter(mkt.adapter_key);
          const countProducts = products.filter((p) => p.marketplace_id === mkt.id).length;
          const countRules = rules.filter((r) => r.marketplace_id === mkt.id).length;
          const credsDetected =
            envStatus.configuredIntegrations[
              mkt.adapter_key as keyof typeof envStatus.configuredIntegrations
            ] ?? false;

          return (
            <Card key={mkt.id}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Store className="h-4 w-4 text-slate-600" />
                    <CardTitle>{mkt.name}</CardTitle>
                  </div>
                  <Badge tone={mkt.is_active ? "success" : "neutral"}>
                    {mkt.is_active ? "Ativo" : "Inativo"}
                  </Badge>
                </div>
                <CardDescription>
                  {adapter?.officialProgramName ?? mkt.code}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-slate-600">
                <div className="flex items-center justify-between">
                  <span>Status da fonte oficial</span>
                  <Badge tone={credsDetected ? "info" : "warning"}>
                    {credsDetected ? "Credenciais no backend" : "Não conectada"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between">
                  <span>Achadinhos cadastrados</span>
                  <span className="font-semibold text-slate-900">{countProducts}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Regras de conformidade ativas</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    {countRules}
                  </span>
                </div>
                <div className="border-t border-slate-100 pt-3">
                  <Link
                    href="/marketplaces"
                    className="font-medium text-slate-800 underline-offset-2 hover:underline"
                  >
                    Ver adaptador e regras →
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Oportunidades capturadas pelo radar</CardTitle>
          <CardDescription>
            Resultados oficiais de busca e monitoramento de preço com aprovação humana obrigatória
          </CardDescription>
        </CardHeader>
        <CardContent>
          <EmptyState
            icon={<Radar className="h-6 w-6" />}
            title="Nenhuma fonte automática conectada nesta fase"
            description="Conecte as credenciais oficiais das APIs dos marketplaces na Fase 2 para receber oportunidades automaticamente no radar. Enquanto isso, cadastre achadinhos manualmente para alimentar seu catálogo e sua fila de aprovação."
            action={
              <Link
                href="/marketplaces"
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Revisar configuração dos marketplaces
              </Link>
            }
          />
        </CardContent>
      </Card>
    </div>
  );
}
