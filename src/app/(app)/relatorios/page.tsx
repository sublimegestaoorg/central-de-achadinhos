import type { Metadata } from "next";
import { BarChart3, MousePointerClick, Package, Send, Store } from "lucide-react";
import {
  Badge,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
} from "@/components/ui/primitives";
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import type { Marketplace, PublicationJobStatus } from "@/types/database";

export const metadata: Metadata = {
  title: "Relatórios",
};

export default async function ReportsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [marketplacesRes, productsRes, linksRes, jobsRes] = await Promise.all([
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
      .from("affiliate_links")
      .select("id, marketplace_id, clicks_count")
      .eq("user_id", userId),
    supabase
      .from("publication_jobs")
      .select("id, status, social_channel_id")
      .eq("user_id", userId),
  ]);

  const marketplaces = (marketplacesRes.data ?? []) as Marketplace[];
  const products = (productsRes.data ?? []) as Array<{
    id: string;
    marketplace_id: string;
    status: string;
  }>;
  const links = (linksRes.data ?? []) as Array<{
    id: string;
    marketplace_id: string;
    clicks_count: number;
  }>;
  const jobs = (jobsRes.data ?? []) as Array<{
    id: string;
    status: PublicationJobStatus;
    social_channel_id: string;
  }>;

  const totalClicks = links.reduce((sum, l) => sum + Number(l.clicks_count ?? 0), 0);
  const totalPublished = jobs.filter((j) => j.status === "published").length;
  const totalPending = jobs.filter((j) =>
    ["draft", "pending_approval", "approved", "scheduled"].includes(j.status)
  ).length;
  const totalFailed = jobs.filter((j) => j.status === "failed").length;

  const hasAnyData = products.length > 0 || links.length > 0 || jobs.length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Relatórios"
        description="Consolidação real por marketplace, links de afiliado e fila de publicações. Sem métricas fictícias."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-xs font-medium text-slate-500">Total de produtos</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {products.length.toLocaleString("pt-BR")}
              </p>
            </div>
            <Package className="h-5 w-5 text-slate-400" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-xs font-medium text-slate-500">Cliques registrados</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {totalClicks.toLocaleString("pt-BR")}
              </p>
            </div>
            <MousePointerClick className="h-5 w-5 text-slate-400" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-xs font-medium text-slate-500">Publicações realizadas</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {totalPublished.toLocaleString("pt-BR")}
              </p>
            </div>
            <Send className="h-5 w-5 text-slate-400" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-start justify-between p-5">
            <div>
              <p className="text-xs font-medium text-slate-500">Pendentes / Erros</p>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {totalPending.toLocaleString("pt-BR")}{" "}
                <span className="text-sm font-normal text-red-600">
                  / {totalFailed.toLocaleString("pt-BR")}
                </span>
              </p>
            </div>
            <BarChart3 className="h-5 w-5 text-slate-400" />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Resumo por marketplace</CardTitle>
          <CardDescription>
            Distribuição real de achadinhos, links e cliques em Mercado Livre, Shopee e Amazon
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!hasAnyData ? (
            <EmptyState
              icon={<BarChart3 className="h-6 w-6" />}
              title="Ainda não há dados para consolidar"
              description="Assim que você cadastrar achadinhos, links de afiliado e publicações, os relatórios serão calculados automaticamente a partir do banco de dados."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs font-semibold uppercase text-slate-500">
                    <th className="py-3 pr-4">Marketplace</th>
                    <th className="py-3 pr-4">Status</th>
                    <th className="py-3 pr-4">Produtos</th>
                    <th className="py-3 pr-4">Links</th>
                    <th className="py-3">Cliques</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {marketplaces.map((mkt) => {
                    const mktProducts = products.filter((p) => p.marketplace_id === mkt.id).length;
                    const mktLinks = links.filter((l) => l.marketplace_id === mkt.id);
                    const mktClicks = mktLinks.reduce(
                      (sum, l) => sum + Number(l.clicks_count ?? 0),
                      0
                    );
                    return (
                      <tr key={mkt.id}>
                        <td className="py-3 pr-4 font-medium text-slate-900">
                          <span className="inline-flex items-center gap-2">
                            <Store className="h-4 w-4 text-slate-400" />
                            {mkt.name}
                          </span>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge tone={mkt.is_active ? "success" : "neutral"}>
                            {mkt.is_active ? "Ativo" : "Inativo"}
                          </Badge>
                        </td>
                        <td className="py-3 pr-4 text-slate-700">{mktProducts}</td>
                        <td className="py-3 pr-4 text-slate-700">{mktLinks.length}</td>
                        <td className="py-3 font-semibold text-slate-900">
                          {mktClicks.toLocaleString("pt-BR")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
