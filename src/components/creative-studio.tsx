"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  Download,
  Image as ImageIcon,
  Loader2,
  Palette,
  PlusCircle,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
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
  Input,
  Label,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import {
  saveCreativeAssetAction,
  saveProductContentAction,
} from "@/app/(app)/actions";
import { useBrand } from "@/components/brand-provider";
import { AI_CONTENT_FIELDS, EMPTY_CONTENT_FIELDS } from "@/lib/ai/content-fields";
import { getContrastingTextColor } from "@/lib/brand";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { calculateDiscountPercent, formatCurrency, formatDateTimeBR } from "@/lib/utils";
import type {
  AiContentFieldKey,
  CreativeFormat,
  ProductContent,
  ProductContentFields,
  SocialChannel,
} from "@/types/database";

export interface StudioProductItem {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  original_price: number | null;
  promo_price: number | null;
  discount_percent: number | null;
  price_confirmed: boolean;
  image_permission_confirmed: boolean;
  signedImageUrl: string | null;
  currency: string;
  coupon_code: string | null;
  marketplace_name: string;
  marketplace_slug: string;
  affiliate_link_id: string | null;
  affiliate_url: string | null;
}

const FORMAT_META: Record<
  CreativeFormat,
  { label: string; width: number; height: number; aspectClass: string; subtitle: string }
> = {
  feed: {
    label: "Instagram Feed (4:5)",
    width: 1080,
    height: 1350,
    aspectClass: "aspect-[4/5]",
    subtitle: "1080 × 1350 px",
  },
  stories: {
    label: "Instagram Stories (9:16)",
    width: 1080,
    height: 1920,
    aspectClass: "aspect-[9/16]",
    subtitle: "1080 × 1920 px",
  },
  status: {
    label: "WhatsApp Status (9:16)",
    width: 1080,
    height: 1920,
    aspectClass: "aspect-[9/16]",
    subtitle: "1080 × 1920 px",
  },
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

export function CreativeStudio({
  userId,
  products,
  channels,
  existingContents,
  initialProductId,
}: {
  userId: string;
  products: StudioProductItem[];
  channels: SocialChannel[];
  existingContents: ProductContent[];
  initialProductId?: string | null;
}) {
  const brand = useBrand();
  const [activeTab, setActiveTab] = useState<"art" | "ai">("art");
  const [selectedProductId, setSelectedProductId] = useState(
    initialProductId && products.some((p) => p.id === initialProductId)
      ? initialProductId
      : products[0]?.id ?? ""
  );
  const [selectedChannelId, setSelectedChannelId] = useState(channels[0]?.id ?? "");

  // Estado do Gerador de Artes
  const [format, setFormat] = useState<CreativeFormat>("feed");
  const [headline, setHeadline] = useState("");
  const [subheadline, setSubheadline] = useState("");
  const [disclosureBadge, setDisclosureBadge] = useState("Publi · Link de afiliado");
  const [showPrice, setShowPrice] = useState(false);
  const [showDiscount, setShowDiscount] = useState(false);
  const [showCoupon, setShowCoupon] = useState(false);
  const [useProductImage, setUseProductImage] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);

  // Estado dos 9 textos IA + versões
  const [contents, setContents] = useState<ProductContentFields>(EMPTY_CONTENT_FIELDS);
  const [selectedContentVersionId, setSelectedContentVersionId] = useState<string | null>(null);
  const [generationSource, setGenerationSource] = useState<"manual" | "gemini" | "hybrid">(
    "manual"
  );
  const [aiModelUsed, setAiModelUsed] = useState<string | null>(null);
  const [generatingAll, setGeneratingAll] = useState(false);
  const [regeneratingField, setRegeneratingField] = useState<AiContentFieldKey | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) ?? null,
    [products, selectedProductId]
  );

  const productVersions = useMemo(
    () => existingContents.filter((c) => c.product_id === selectedProductId),
    [existingContents, selectedProductId]
  );

  useEffect(() => {
    if (!selectedProduct) return;
    setHeadline(selectedProduct.title);
    setSubheadline(selectedProduct.description?.slice(0, 140) ?? "");
    setShowPrice(Boolean(selectedProduct.price_confirmed && selectedProduct.promo_price !== null));
    setShowDiscount(
      Boolean(
        selectedProduct.price_confirmed &&
          calculateDiscountPercent(selectedProduct.original_price, selectedProduct.promo_price) !==
            null
      )
    );
    setShowCoupon(Boolean(selectedProduct.coupon_code));
    setUseProductImage(
      Boolean(selectedProduct.signedImageUrl && selectedProduct.image_permission_confirmed)
    );

    const latestVersion = productVersions[0];
    if (latestVersion) {
      setSelectedContentVersionId(latestVersion.id);
      setContents({
        commercial_title: latestVersion.commercial_title,
        short_description: latestVersion.short_description,
        instagram_persuasive_text: latestVersion.instagram_persuasive_text,
        instagram_caption: latestVersion.instagram_caption,
        instagram_stories_text: latestVersion.instagram_stories_text,
        whatsapp_status_text: latestVersion.whatsapp_status_text,
        whatsapp_group_message: latestVersion.whatsapp_group_message,
        hashtags: latestVersion.hashtags,
        call_to_action: latestVersion.call_to_action,
      });
      setGenerationSource(latestVersion.generation_source);
      setAiModelUsed(latestVersion.ai_model);
    } else {
      setSelectedContentVersionId(null);
      setContents(EMPTY_CONTENT_FIELDS);
      setGenerationSource("manual");
      setAiModelUsed(null);
    }
  }, [selectedProduct, productVersions]);

  if (products.length === 0) {
    return (
      <EmptyState
        icon={<Palette className="h-6 w-6" />}
        title="Cadastre um achadinho para usar o Estúdio de criação"
        description="O Estúdio gera artes de Feed, Stories e Status com sua identidade visual e textos com IA a partir de produtos reais."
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

  const computedDiscount = selectedProduct
    ? calculateDiscountPercent(selectedProduct.original_price, selectedProduct.promo_price)
    : null;
  const canShowPrice = Boolean(
    selectedProduct?.price_confirmed && selectedProduct.promo_price !== null
  );
  const canShowDiscount = Boolean(canShowPrice && computedDiscount !== null);
  const canShowCoupon = Boolean(selectedProduct?.coupon_code);
  const canUseProductImage = Boolean(
    selectedProduct?.signedImageUrl && selectedProduct.image_permission_confirmed
  );

  async function renderArtToBlob(): Promise<Blob | null> {
    if (!selectedProduct) return null;
    const meta = FORMAT_META[format];
    const canvas = document.createElement("canvas");
    canvas.width = meta.width;
    canvas.height = meta.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    const primaryFg = getContrastingTextColor(brand.primaryColor);
    const secondaryFg = getContrastingTextColor(brand.secondaryColor);

    // Fundo com cor secundária da identidade do perfil
    ctx.fillStyle = brand.secondaryColor;
    ctx.fillRect(0, 0, meta.width, meta.height);

    // Cabeçalho com cor principal
    ctx.fillStyle = brand.primaryColor;
    ctx.fillRect(0, 0, meta.width, 190);

    ctx.fillStyle = primaryFg;
    ctx.font = "bold 44px sans-serif";
    ctx.fillText(brand.profileName, 64, 96);
    if (brand.instagramHandle) {
      ctx.font = "500 28px sans-serif";
      ctx.fillText(`@${brand.instagramHandle.replace(/^@/, "")}`, 64, 144);
    }

    // Badge de publicidade / link de afiliado (conformidade obrigatória)
    ctx.fillStyle = brand.accentColor;
    ctx.fillRect(64, 224, meta.width - 128, 60);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "bold 26px sans-serif";
    ctx.fillText(`${disclosureBadge} · ${selectedProduct.marketplace_name}`, 92, 263);

    let yCursor = 330;

    // Imagem do produto (somente se autorizada)
    if (useProductImage && canUseProductImage && selectedProduct.signedImageUrl) {
      try {
        const img = new window.Image();
        img.crossOrigin = "anonymous";
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("img"));
          img.src = selectedProduct.signedImageUrl!;
        });
        const boxH = format === "feed" ? 440 : 660;
        const boxW = meta.width - 128;
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(64, yCursor, boxW, boxH);
        const scale = Math.min(boxW / img.width, boxH / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        ctx.drawImage(
          img,
          64 + (boxW - drawW) / 2,
          yCursor + (boxH - drawH) / 2,
          drawW,
          drawH
        );
        yCursor += boxH + 48;
      } catch {
        // Segue sem imagem caso CORS bloqueie no navegador
      }
    }

    // Título principal
    ctx.fillStyle = secondaryFg;
    ctx.font = "bold 54px sans-serif";
    const headlineLines = wrapCanvasText(ctx, headline || selectedProduct.title, meta.width - 128, 3);
    for (const line of headlineLines) {
      ctx.fillText(line, 64, yCursor);
      yCursor += 68;
    }

    if (subheadline.trim()) {
      yCursor += 12;
      ctx.font = "400 32px sans-serif";
      const subLines = wrapCanvasText(ctx, subheadline.trim(), meta.width - 128, 3);
      for (const line of subLines) {
        ctx.fillText(line, 64, yCursor);
        yCursor += 44;
      }
    }

    // Preço & desconto SOMENTE se confirmados
    if (showPrice && canShowPrice) {
      yCursor += 36;
      ctx.fillStyle = brand.primaryColor;
      ctx.fillRect(64, yCursor, meta.width - 128, 150);
      ctx.fillStyle = primaryFg;
      ctx.font = "bold 64px sans-serif";
      ctx.fillText(
        formatCurrency(selectedProduct.promo_price, selectedProduct.currency),
        96,
        yCursor + 86
      );
      if (showDiscount && canShowDiscount && computedDiscount !== null) {
        ctx.font = "bold 36px sans-serif";
        ctx.fillText(`-${computedDiscount}% OFF`, meta.width - 330, yCursor + 82);
      }
      if (selectedProduct.original_price && selectedProduct.original_price > (selectedProduct.promo_price ?? 0)) {
        ctx.font = "400 28px sans-serif";
        ctx.fillText(
          `Antes: ${formatCurrency(selectedProduct.original_price, selectedProduct.currency)}`,
          96,
          yCursor + 128
        );
      }
      yCursor += 186;
    }

    if (showCoupon && canShowCoupon && selectedProduct.coupon_code) {
      ctx.fillStyle = "#0F172A";
      ctx.fillRect(64, yCursor, meta.width - 128, 80);
      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 34px monospace";
      ctx.fillText(`CUPOM: ${selectedProduct.coupon_code}`, 96, yCursor + 52);
    }

    // Rodapé de conformidade
    ctx.fillStyle = secondaryFg;
    ctx.font = "400 24px sans-serif";
    ctx.fillText(
      "Preço e disponibilidade sujeitos a alteração sem aviso prévio.",
      64,
      meta.height - 64
    );

    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
  }

  async function handleDownloadPng() {
    setExportingPng(true);
    try {
      const blob = await renderArtToBlob();
      if (!blob) {
        setFeedback({ ok: false, message: "Não foi possível renderizar a arte em PNG." });
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `arte-${format}-${Date.now()}.png`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExportingPng(false);
    }
  }

  async function handleSaveArt(targetStatus: "draft" | "pending_approval" | "saved_for_future") {
    if (!selectedProduct) return;
    setFeedback(null);
    setExportingPng(true);

    let exportedPath: string | null = null;
    try {
      const blob = await renderArtToBlob();
      if (blob) {
        const supabase = createSupabaseBrowserClient();
        const path = `${userId}/creatives/${selectedProduct.id}-${format}-${Date.now()}.png`;
        const { error } = await supabase.storage.from("product-media").upload(path, blob, {
          contentType: "image/png",
          upsert: false,
        });
        if (!error) {
          exportedPath = path;
        }
      }
    } catch {
      // Salva metadados da arte mesmo se o upload PNG falhar
    } finally {
      setExportingPng(false);
    }

    startTransition(async () => {
      const res = await saveCreativeAssetAction({
        product_id: selectedProduct.id,
        product_content_id: selectedContentVersionId,
        format,
        headline: headline || selectedProduct.title,
        subheadline,
        show_price: showPrice && canShowPrice,
        show_discount: showDiscount && canShowDiscount,
        show_coupon: showCoupon && canShowCoupon,
        use_product_image: useProductImage && canUseProductImage,
        disclosure_badge: disclosureBadge,
        design_config: {
          width: FORMAT_META[format].width,
          height: FORMAT_META[format].height,
          primaryColor: brand.primaryColor,
          secondaryColor: brand.secondaryColor,
          accentColor: brand.accentColor,
          typographyFont: brand.typographyFont,
        },
        exported_image_path: exportedPath,
        status: targetStatus,
        social_channel_id: targetStatus === "pending_approval" ? selectedChannelId : null,
        caption:
          format === "stories"
            ? contents.instagram_stories_text || headline
            : format === "status"
              ? contents.whatsapp_status_text || headline
              : contents.instagram_caption || headline,
      });

      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  async function handleGenerateAllAi() {
    if (!selectedProduct || !selectedProduct.affiliate_url) {
      setFeedback({ ok: false, message: "Este produto não possui link de afiliado cadastrado." });
      return;
    }

    setGeneratingAll(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/ai/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "all",
          product_id: selectedProduct.id,
          product_content_id: selectedContentVersionId,
          product: {
            title: selectedProduct.title,
            description: selectedProduct.description,
            category: selectedProduct.category,
            marketplaceName: selectedProduct.marketplace_name,
            marketplaceSlug: selectedProduct.marketplace_slug,
            currentPrice: selectedProduct.promo_price,
            previousPrice: selectedProduct.original_price,
            discountPercent: computedDiscount,
            priceConfirmed: selectedProduct.price_confirmed,
            couponCode: selectedProduct.coupon_code,
            affiliateUrl: selectedProduct.affiliate_url,
          },
        }),
      });

      const payload = (await res.json()) as {
        ok: boolean;
        message?: string;
        model?: string;
        content?: ProductContentFields;
      };
      if (!payload.ok || !payload.content) {
        setFeedback({ ok: false, message: payload.message ?? "Erro ao gerar conteúdos com IA." });
        return;
      }

      setContents(payload.content);
      setGenerationSource("gemini");
      setAiModelUsed(payload.model ?? "gemini-2.5-flash");
      setFeedback({
        ok: true,
        message: "Conteúdos gerados com IA! Revise, edite se desejar e salve uma nova versão.",
      });
    } catch {
      setFeedback({ ok: false, message: "Falha ao chamar o serviço de IA." });
    } finally {
      setGeneratingAll(false);
    }
  }

  async function handleRegenerateField(field: AiContentFieldKey) {
    if (!selectedProduct || !selectedProduct.affiliate_url) return;
    setRegeneratingField(field);
    setFeedback(null);
    try {
      const res = await fetch("/api/ai/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "field",
          field,
          product_id: selectedProduct.id,
          product_content_id: selectedContentVersionId,
          current_text: contents[field],
          product: {
            title: selectedProduct.title,
            description: selectedProduct.description,
            category: selectedProduct.category,
            marketplaceName: selectedProduct.marketplace_name,
            marketplaceSlug: selectedProduct.marketplace_slug,
            currentPrice: selectedProduct.promo_price,
            previousPrice: selectedProduct.original_price,
            discountPercent: computedDiscount,
            priceConfirmed: selectedProduct.price_confirmed,
            couponCode: selectedProduct.coupon_code,
            affiliateUrl: selectedProduct.affiliate_url,
          },
        }),
      });
      const payload = (await res.json()) as { ok: boolean; value?: string; message?: string };
      if (!payload.ok) {
        setFeedback({ ok: false, message: payload.message ?? "Erro ao regenerar campo." });
        return;
      }
      setContents((prev) => ({ ...prev, [field]: payload.value ?? prev[field] }));
      setGenerationSource((prev) => (prev === "manual" ? "hybrid" : prev));
    } finally {
      setRegeneratingField(null);
    }
  }

  function handleSaveVersion(asNewVersion: boolean, sendToApproval: boolean) {
    if (!selectedProduct) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await saveProductContentAction({
        product_id: selectedProduct.id,
        affiliate_link_id: selectedProduct.affiliate_link_id,
        content_id: asNewVersion ? null : selectedContentVersionId,
        status: sendToApproval ? "pending_approval" : "draft",
        generation_source: generationSource,
        ai_model: aiModelUsed,
        ...contents,
        social_channel_id: sendToApproval ? selectedChannelId : null,
        send_to_approval: sendToApproval,
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok && res.data) {
        setSelectedContentVersionId(res.data.contentId);
      }
    });
  }

  async function handleCopy(key: string, value: string) {
    if (!value.trim()) return;
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  }

  const formatMeta = FORMAT_META[format];

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {/* Barra de seleção de produto e modo */}
      <Card>
        <CardContent className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-3 lg:items-end">
          <div className="lg:col-span-2">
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
          <div className="grid grid-cols-2 rounded-lg bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("art")}
              className={`rounded-md py-2 text-xs font-medium transition ${
                activeTab === "art"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Artes (Feed / Stories / Status)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("ai")}
              className={`rounded-md py-2 text-xs font-medium transition ${
                activeTab === "ai"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Textos IA ({productVersions.length} versão(ões))
            </button>
          </div>
        </CardContent>
      </Card>

      {activeTab === "art" && selectedProduct ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Controles da arte */}
          <Card className="lg:col-span-6">
            <CardHeader>
              <CardTitle>Configurar arte de divulgação</CardTitle>
              <CardDescription>
                Aplica sua identidade visual configurada e exibe preço/desconto/cupom somente quando
                confirmados.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="mb-1.5">Formato da arte</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(["feed", "stories", "status"] as CreativeFormat[]).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => setFormat(fmt)}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        format === fmt
                          ? "border-brand-primary bg-brand-secondary/70"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-900">
                        {FORMAT_META[fmt].label}
                      </p>
                      <p className="text-[11px] text-slate-500">{FORMAT_META[fmt].subtitle}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label className="mb-1.5">Título da arte</Label>
                <Input value={headline} onChange={(e) => setHeadline(e.target.value)} />
              </div>

              <div>
                <Label className="mb-1.5">Subtítulo / destaque</Label>
                <Textarea
                  rows={2}
                  value={subheadline}
                  onChange={(e) => setSubheadline(e.target.value)}
                  placeholder="Destaque objetivo sem inventar benefícios..."
                />
              </div>

              <div>
                <Label className="mb-1.5">Selo obrigatório de transparência</Label>
                <Input
                  value={disclosureBadge}
                  onChange={(e) => setDisclosureBadge(e.target.value)}
                />
              </div>

              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <p className="font-semibold text-slate-800">
                  Elementos condicionais (conformidade)
                </p>

                <label className="flex items-center justify-between gap-2">
                  <span className={canUseProductImage ? "text-slate-700" : "text-slate-400"}>
                    Usar imagem original do produto
                    {!canUseProductImage ? " (envie imagem e confirme permissão no cadastro)" : ""}
                  </span>
                  <input
                    type="checkbox"
                    checked={useProductImage && canUseProductImage}
                    disabled={!canUseProductImage}
                    onChange={(e) => setUseProductImage(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </label>

                <label className="flex items-center justify-between gap-2">
                  <span className={canShowPrice ? "text-slate-700" : "text-slate-400"}>
                    Exibir preço atual confirmado (
                    {canShowPrice
                      ? formatCurrency(selectedProduct.promo_price, selectedProduct.currency)
                      : "não confirmado"}
                    )
                  </span>
                  <input
                    type="checkbox"
                    checked={showPrice && canShowPrice}
                    disabled={!canShowPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </label>

                <label className="flex items-center justify-between gap-2">
                  <span className={canShowDiscount ? "text-slate-700" : "text-slate-400"}>
                    Exibir desconto calculado (
                    {canShowDiscount && computedDiscount !== null ? `-${computedDiscount}%` : "indisponível"}
                    )
                  </span>
                  <input
                    type="checkbox"
                    checked={showDiscount && canShowDiscount}
                    disabled={!canShowDiscount}
                    onChange={(e) => setShowDiscount(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </label>

                <label className="flex items-center justify-between gap-2">
                  <span className={canShowCoupon ? "text-slate-700" : "text-slate-400"}>
                    Exibir cupom ({selectedProduct.coupon_code ?? "nenhum cadastrado"})
                  </span>
                  <input
                    type="checkbox"
                    checked={showCoupon && canShowCoupon}
                    disabled={!canShowCoupon}
                    onChange={(e) => setShowCoupon(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                </label>
              </div>

              <div>
                <Label className="mb-1.5">Canal de destino (ao enviar para Aprovações)</Label>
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

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <Button
                  type="button"
                  disabled={isPending || exportingPng}
                  onClick={() => handleSaveArt("pending_approval")}
                >
                  <Send className="h-4 w-4" />
                  Salvar e enviar para Aprovações
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isPending || exportingPng}
                  onClick={() => handleSaveArt("draft")}
                >
                  <Save className="h-4 w-4" />
                  Salvar rascunho
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={exportingPng}
                  onClick={handleDownloadPng}
                >
                  <Download className="h-4 w-4" />
                  Baixar PNG ({formatMeta.subtitle})
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Preview ao vivo da arte */}
          <Card className="lg:col-span-6">
            <CardHeader>
              <CardTitle>Pré-visualização antes de aprovar</CardTitle>
              <CardDescription>
                {formatMeta.label} · Identidade visual de {brand.profileName}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center">
              <div
                className={`flex w-full max-w-[360px] flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 shadow-lg ${formatMeta.aspectClass}`}
                style={{
                  backgroundColor: brand.secondaryColor,
                  color: getContrastingTextColor(brand.secondaryColor),
                }}
              >
                {/* Header da marca */}
                <div
                  className="flex items-center justify-between px-4 py-3"
                  style={{
                    backgroundColor: brand.primaryColor,
                    color: getContrastingTextColor(brand.primaryColor),
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {brand.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={brand.logoUrl}
                        alt={brand.profileName}
                        className="h-8 w-8 rounded-lg object-cover"
                      />
                    ) : (
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-xs font-bold">
                        {brand.profileName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold">{brand.profileName}</p>
                      {brand.instagramHandle ? (
                        <p className="truncate text-[10px] opacity-80">
                          @{brand.instagramHandle.replace(/^@/, "")}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium">
                    {selectedProduct.marketplace_name}
                  </span>
                </div>

                {/* Corpo da arte */}
                <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                  <div
                    className="inline-flex w-fit items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold text-white"
                    style={{ backgroundColor: brand.accentColor }}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {disclosureBadge}
                  </div>

                  {useProductImage && canUseProductImage && selectedProduct.signedImageUrl ? (
                    <div className="flex flex-1 items-center justify-center overflow-hidden rounded-xl bg-white p-2 shadow-sm">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selectedProduct.signedImageUrl}
                        alt={headline}
                        className="max-h-48 w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-300/60 bg-white/50 p-4 text-center">
                      <div className="text-slate-400">
                        <ImageIcon className="mx-auto h-7 w-7" />
                        <p className="mt-1 text-[10px]">Layout tipográfico (sem foto)</p>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="line-clamp-3 text-base font-bold leading-snug">
                      {headline || selectedProduct.title}
                    </h3>
                    {subheadline.trim() ? (
                      <p className="line-clamp-2 text-xs opacity-80">{subheadline}</p>
                    ) : null}

                    {showPrice && canShowPrice ? (
                      <div
                        className="flex items-center justify-between rounded-xl px-3 py-2.5"
                        style={{
                          backgroundColor: brand.primaryColor,
                          color: getContrastingTextColor(brand.primaryColor),
                        }}
                      >
                        <div>
                          {selectedProduct.original_price &&
                          selectedProduct.original_price > (selectedProduct.promo_price ?? 0) ? (
                            <p className="text-[10px] line-through opacity-75">
                              {formatCurrency(
                                selectedProduct.original_price,
                                selectedProduct.currency
                              )}
                            </p>
                          ) : null}
                          <p className="text-lg font-extrabold">
                            {formatCurrency(selectedProduct.promo_price, selectedProduct.currency)}
                          </p>
                        </div>
                        {showDiscount && canShowDiscount && computedDiscount !== null ? (
                          <span className="rounded-lg bg-emerald-500 px-2 py-1 text-xs font-bold text-white">
                            -{computedDiscount}%
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {showCoupon && canShowCoupon && selectedProduct.coupon_code ? (
                      <div className="rounded-lg bg-slate-900 px-3 py-1.5 text-center font-mono text-xs font-bold text-white">
                        CUPOM: {selectedProduct.coupon_code}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="border-t border-black/10 px-4 py-2 text-center text-[9px] opacity-75">
                  Preço e disponibilidade sujeitos a alteração sem aviso prévio.
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === "ai" && selectedProduct ? (
        <div className="space-y-4">
          <Card>
            <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Versões de conteúdo com IA (Gemini)</CardTitle>
                <CardDescription>
                  Um mesmo produto pode ter múltiplas versões e formatos sem duplicar o cadastro.
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={handleGenerateAllAi}
                  disabled={generatingAll}
                >
                  {generatingAll ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Gerando com Gemini...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Gerar os 9 conteúdos com IA
                    </>
                  )}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {productVersions.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">Versões salvas:</span>
                  {productVersions.map((ver) => (
                    <button
                      key={ver.id}
                      type="button"
                      onClick={() => {
                        setSelectedContentVersionId(ver.id);
                        setContents({
                          commercial_title: ver.commercial_title,
                          short_description: ver.short_description,
                          instagram_persuasive_text: ver.instagram_persuasive_text,
                          instagram_caption: ver.instagram_caption,
                          instagram_stories_text: ver.instagram_stories_text,
                          whatsapp_status_text: ver.whatsapp_status_text,
                          whatsapp_group_message: ver.whatsapp_group_message,
                          hashtags: ver.hashtags,
                          call_to_action: ver.call_to_action,
                        });
                      }}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        selectedContentVersionId === ver.id
                          ? "border-brand-primary bg-brand-primary text-brand-primary-foreground"
                          : "border-slate-200 bg-white text-slate-700"
                      }`}
                    >
                      v{ver.version_number} · {ver.status} ({formatDateTimeBR(ver.updated_at)})
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {AI_CONTENT_FIELDS.map((field) => (
                  <div
                    key={field.key}
                    className="space-y-2 rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <Label className="text-slate-900">{field.label}</Label>
                        <p className="text-[11px] text-slate-500">{field.description}</p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => handleCopy(field.key, contents[field.key])}
                        >
                          {copiedKey === field.key ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={regeneratingField === field.key || generatingAll}
                          onClick={() => handleRegenerateField(field.key)}
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${
                              regeneratingField === field.key ? "animate-spin" : ""
                            }`}
                          />
                          Regenerar
                        </Button>
                      </div>
                    </div>
                    <Textarea
                      rows={field.rows}
                      value={contents[field.key]}
                      onChange={(e) => {
                        const val = e.target.value;
                        setContents((prev) => ({ ...prev, [field.key]: val }));
                        setGenerationSource((prev) => (prev === "gemini" ? "hybrid" : prev));
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-end sm:justify-between">
                <div className="sm:w-72">
                  <Label className="mb-1.5">Canal para encaminhamento</Label>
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
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isPending}
                    onClick={() => handleSaveVersion(true, false)}
                  >
                    <Save className="h-4 w-4" />
                    Salvar nova versão (rascunho)
                  </Button>
                  <Button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSaveVersion(true, true)}
                  >
                    <Send className="h-4 w-4" />
                    Salvar e enviar para Aprovações
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
