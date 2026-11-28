"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  ExternalLink,
  Package,
  PlusCircle,
  Search,
  Trash2,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  EmptyState,
  Input,
  Select,
} from "@/components/ui/primitives";
import { deleteProductAction, updateProductStatusAction } from "@/app/(app)/actions";
import { calculateDiscountPercent, formatCurrency, formatDateTimeBR } from "@/lib/utils";
import type { Marketplace, ProductStatus } from "@/types/database";

export interface ProductListItem {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  original_url: string;
  signedImageUrl: string | null;
  original_price: number | null;
  promo_price: number | null;
  currency: string;
  coupon_code: string | null;
  status: ProductStatus;
  created_at: string;
  marketplace_id: string;
  marketplace_name: string;
  affiliate_url: string | null;
  clicks_count: number;
}

const STATUS_META: Record<
  ProductStatus,
  { label: string; tone: "neutral" | "success" | "warning" | "danger" }
> = {
  draft: { label: "Rascunho", tone: "neutral" },
  active: { label: "Ativo", tone: "success" },
  paused: { label: "Pausado", tone: "warning" },
  archived: { label: "Arquivado", tone: "neutral" },
};

export function ProductsManager({
  products,
  marketplaces,
}: {
  products: ProductListItem[];
  marketplaces: Marketplace[];
}) {
  const [search, setSearch] = useState("");
  const [marketplaceFilter, setMarketplaceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((item) => {
      if (marketplaceFilter !== "all" && item.marketplace_id !== marketplaceFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.category?.toLowerCase().includes(q) ?? false) ||
        (item.coupon_code?.toLowerCase().includes(q) ?? false) ||
        item.marketplace_name.toLowerCase().includes(q)
      );
    });
  }, [products, search, marketplaceFilter, statusFilter]);

  async function handleCopyLink(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setFeedback({ ok: false, message: "Não foi possível copiar o link para a área de transferência." });
    }
  }

  function handleStatusChange(productId: string, nextStatus: ProductStatus) {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateProductStatusAction(productId, nextStatus);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  function handleDelete(productId: string, title: string) {
    if (!window.confirm(`Deseja realmente excluir "${title}"? Esta ação não pode ser desfeita.`)) {
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteProductAction(productId);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  return (
    <div className="space-y-4">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {/* Filtros */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-4">
          <div className="relative sm:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por título, categoria ou cupom..."
              className="pl-9"
            />
          </div>
          <Select
            value={marketplaceFilter}
            onChange={(e) => setMarketplaceFilter(e.target.value)}
            aria-label="Filtrar por marketplace"
          >
            <option value="all">Todos os marketplaces</option>
            {marketplaces.map((mkt) => (
              <option key={mkt.id} value={mkt.id}>
                {mkt.name}
              </option>
            ))}
          </Select>
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por status"
          >
            <option value="all">Todos os status</option>
            <option value="active">Ativo</option>
            <option value="draft">Rascunho</option>
            <option value="paused">Pausado</option>
            <option value="archived">Arquivado</option>
          </Select>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Package className="h-6 w-6" />}
          title={
            products.length === 0
              ? "Nenhum achadinho cadastrado"
              : "Nenhum produto encontrado com esses filtros"
          }
          description={
            products.length === 0
              ? "Adicione produtos de Mercado Livre, Shopee ou Amazon com seus links de afiliado para gerenciar e aprovar publicações."
              : "Tente limpar a busca ou selecionar outro marketplace."
          }
          action={
            products.length === 0 ? (
              <Link
                href="/produtos/novo"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground"
              >
                <PlusCircle className="h-4 w-4" />
                Cadastrar primeiro achadinho
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((product) => {
            const discount = calculateDiscountPercent(product.original_price, product.promo_price);
            const meta = STATUS_META[product.status];
            return (
              <Card key={product.id} className="flex flex-col overflow-hidden">
                <div className="relative h-44 bg-slate-100">
                  {product.signedImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={product.signedImageUrl}
                      alt={product.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-slate-400">
                      <Package className="h-10 w-10" />
                    </div>
                  )}
                  <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                    <Badge tone="brand">{product.marketplace_name}</Badge>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>
                  {discount !== null ? (
                    <span className="absolute right-3 top-3 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold text-white">
                      -{discount}%
                    </span>
                  ) : null}
                </div>

                <CardContent className="flex flex-1 flex-col justify-between gap-4 p-4">
                  <div>
                    <h3 className="line-clamp-2 text-sm font-semibold text-slate-900">
                      {product.title}
                    </h3>
                    {product.category ? (
                      <p className="mt-0.5 text-xs text-slate-500">{product.category}</p>
                    ) : null}

                    <div className="mt-3 flex items-baseline gap-2">
                      <span className="text-lg font-bold text-slate-900">
                        {formatCurrency(product.promo_price ?? product.original_price, product.currency)}
                      </span>
                      {product.original_price && product.promo_price && product.promo_price < product.original_price ? (
                        <span className="text-xs text-slate-400 line-through">
                          {formatCurrency(product.original_price, product.currency)}
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>Cliques: {product.clicks_count.toLocaleString("pt-BR")}</span>
                      {product.coupon_code ? (
                        <Badge tone="info">Cupom: {product.coupon_code}</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Cadastrado em {formatDateTimeBR(product.created_at)}
                    </p>
                  </div>

                  <div className="space-y-2 border-t border-slate-100 pt-3">
                    <div className="flex flex-wrap gap-2">
                      {product.affiliate_url ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleCopyLink(product.id, product.affiliate_url!)}
                          className="flex-1"
                        >
                          {copiedId === product.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                              Copiado
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copiar link
                            </>
                          )}
                        </Button>
                      ) : null}
                      <a
                        href={product.affiliate_url ?? product.original_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Abrir
                      </a>
                      <Link
                        href={`/estudio?product=${product.id}`}
                        className="inline-flex h-8 items-center justify-center rounded-lg bg-brand-secondary px-3 text-xs font-medium text-brand-secondary-foreground hover:opacity-90"
                      >
                        Estúdio / IA
                      </Link>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <Select
                        value={product.status}
                        disabled={isPending}
                        onChange={(e) =>
                          handleStatusChange(product.id, e.target.value as ProductStatus)
                        }
                        className="h-8 text-xs"
                        aria-label={`Alterar status de ${product.title}`}
                      >
                        <option value="active">Ativo</option>
                        <option value="draft">Rascunho</option>
                        <option value="paused">Pausado</option>
                        <option value="archived">Arquivado</option>
                      </Select>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleDelete(product.id, product.title)}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        title="Excluir produto"
                        aria-label={`Excluir ${product.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
