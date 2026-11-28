"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Check, Copy, Palette, PlusCircle, Send, Sparkles } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Label,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { createPublicationJobAction } from "@/app/(app)/actions";
import { useBrand } from "@/components/brand-provider";
import { renderPublicationTemplate } from "@/lib/brand";
import { formatCurrency } from "@/lib/utils";
import type { SocialChannel } from "@/types/database";

export interface StudioProductItem {
  id: string;
  title: string;
  original_price: number | null;
  promo_price: number | null;
  currency: string;
  coupon_code: string | null;
  marketplace_name: string;
  affiliate_link_id: string | null;
  affiliate_url: string | null;
}

export function CreativeStudio({
  products,
  channels,
}: {
  products: StudioProductItem[];
  channels: SocialChannel[];
}) {
  const brand = useBrand();
  const [selectedProductId, setSelectedProductId] = useState(products[0]?.id ?? "");
  const [selectedChannelId, setSelectedChannelId] = useState(channels[0]?.id ?? "");
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    brand.publicationTemplates[0]?.id ?? ""
  );
  const [caption, setCaption] = useState("");
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId]
  );

  function handleApplyTemplate(templateId = selectedTemplateId) {
    const template = brand.publicationTemplates.find((tpl) => tpl.id === templateId);
    if (!template || !selectedProduct) return;

    const rendered = renderPublicationTemplate(template, {
      titulo: selectedProduct.title,
      preco_original: formatCurrency(selectedProduct.original_price, selectedProduct.currency),
      preco_promocional: formatCurrency(
        selectedProduct.promo_price ?? selectedProduct.original_price,
        selectedProduct.currency
      ),
      cupom: selectedProduct.coupon_code ?? "",
      link: selectedProduct.affiliate_url ?? "",
    });
    setCaption(rendered);
  }

  async function handleCopy() {
    if (!caption.trim()) return;
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFeedback({ ok: false, message: "Não foi possível copiar o texto." });
    }
  }

  function handleSaveToQueue(status: "draft" | "pending_approval") {
    if (!selectedProduct || !selectedChannel) return;
    setFeedback(null);
    const tpl = brand.publicationTemplates.find((t) => t.id === selectedTemplateId);

    startTransition(async () => {
      const res = await createPublicationJobAction({
        product_id: selectedProduct.id,
        affiliate_link_id: selectedProduct.affiliate_link_id,
        social_channel_id: selectedChannel.id,
        caption,
        template_name: tpl?.name ?? "",
        status,
      });
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  if (products.length === 0) {
    return (
      <EmptyState
        icon={<Palette className="h-6 w-6" />}
        title="Cadastre um achadinho para usar o Estúdio de criação"
        description="O Estúdio monta legendas e roteiros reais a partir dos seus produtos cadastrados e dos modelos da sua identidade visual."
        action={
          <Link
            href="/produtos/novo"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground"
          >
            <PlusCircle className="h-4 w-4" />
            Cadastrar primeiro achadinho
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      <Alert tone="info" title="Fluxo com aprovação humana obrigatória">
        Na Fase 1, o Estúdio gera e prepara a peça a partir dos seus modelos salvos (sem IA
        simulada e sem publicação automática). Envie para Aprovações ou copie o texto para
        compartilhamento assistido.
      </Alert>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Controles */}
        <Card>
          <CardHeader>
            <CardTitle>Composição da oferta</CardTitle>
            <CardDescription>
              Selecione produto real, canal de destino e modelo da sua marca
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label className="mb-1.5">Produto cadastrado</Label>
              <Select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.marketplace_name})
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label className="mb-1.5">Canal de publicação</Label>
              <Select
                value={selectedChannelId}
                onChange={(e) => setSelectedChannelId(e.target.value)}
              >
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label className="mb-1.5">Modelo de publicação (Configurações)</Label>
              <div className="flex gap-2">
                <Select
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(e.target.value)}
                >
                  {brand.publicationTemplates.length === 0 ? (
                    <option value="">Nenhum modelo cadastrado</option>
                  ) : (
                    brand.publicationTemplates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </option>
                    ))
                  )}
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleApplyTemplate()}
                  disabled={brand.publicationTemplates.length === 0}
                >
                  <Sparkles className="h-4 w-4" />
                  Aplicar
                </Button>
              </div>
            </div>

            <div>
              <Label className="mb-1.5">Texto / legenda da publicação</Label>
              <Textarea
                rows={8}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Clique em 'Aplicar' para preencher a partir do modelo selecionado ou escreva sua legenda aqui..."
              />
            </div>

            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
              <Button
                type="button"
                disabled={isPending || caption.trim().length < 5}
                onClick={() => handleSaveToQueue("pending_approval")}
              >
                <Send className="h-4 w-4" />
                Enviar para Aprovações
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={isPending || caption.trim().length < 5}
                onClick={() => handleSaveToQueue("draft")}
              >
                Salvar rascunho
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={!caption.trim()}
                onClick={handleCopy}
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-600" />
                    Copiado
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Copiar texto
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Prévia visual com identidade do proprietário */}
        <Card>
          <CardHeader>
            <CardTitle>Prévia editorial</CardTitle>
            <CardDescription>
              Visualização baseada na identidade visual configurada em Configurações
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div
              className="rounded-xl border border-slate-200 p-4"
              style={{ backgroundColor: brand.secondaryColor }}
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div
                    className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold"
                    style={{
                      backgroundColor: brand.primaryColor,
                      color: "var(--brand-primary-foreground)",
                    }}
                  >
                    {brand.profileName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{brand.profileName}</p>
                    <p className="text-[11px] text-slate-500">
                      {selectedChannel?.name ?? "Canal"}
                    </p>
                  </div>
                </div>
                <Badge tone="neutral">{selectedProduct?.marketplace_name ?? "Marketplace"}</Badge>
              </div>

              <div className="min-h-[180px] whitespace-pre-wrap rounded-lg bg-white p-4 text-sm text-slate-800 shadow-sm">
                {caption.trim() ||
                  "Selecione um modelo ao lado e clique em Aplicar para visualizar o texto formatado com os dados reais do produto."}
              </div>
            </div>

            <div className="text-xs text-slate-500">
              Integração opcional com <strong>Gemini</strong> para sugestões de copy será ativada
              em fase posterior mantendo sempre a aprovação humana obrigatória.
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
