"use client";

import { useMemo, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ImagePlus,
  Link2,
  Loader2,
  RefreshCw,
  Save,
  Search,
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
  Input,
  Label,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { createProductAction, saveProductContentAction } from "@/app/(app)/actions";
import { AI_CONTENT_FIELDS, EMPTY_CONTENT_FIELDS } from "@/lib/ai/content-fields";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import {
  calculateDiscountPercent,
  formatCurrency,
  formatDateTimeBR,
  sanitizeStorageFileName,
} from "@/lib/utils";
import type {
  AffiliateAccount,
  AiContentFieldKey,
  Marketplace,
  ProductContentFields,
  ProductDataSource,
  ProductStatus,
  SocialChannel,
} from "@/types/database";

interface InspectLinkResponse {
  ok: boolean;
  message?: string;
  analyzed?: {
    valid: boolean;
    rawUrl: string;
    marketplaceSlug: "mercadolivre" | "shopee" | "amazon" | null;
    marketplaceName: string | null;
    isShortLink: boolean;
    externalProductId: string | null;
    canonicalKey: string | null;
    preservedParams: Record<string, string>;
    affiliateIndicators: Record<string, string>;
    complianceNotice: string | null;
  };
  marketplace?: {
    id: string;
    slug: string;
    name: string;
    code: string;
  } | null;
  complianceRules?: Array<{
    id: string;
    rule_code: string;
    title: string;
    description: string;
    severity: string;
  }>;
  duplicateProduct?: {
    id: string;
    title: string;
    promo_price: number | null;
    original_price: number | null;
    status: string;
    updated_at: string;
    contents_count: number;
  } | null;
  officialLookup?: {
    fetched: boolean;
    mode: "official_api" | "manual_fallback";
    reason: string;
    data: {
      title: string | null;
      description: string | null;
      imageUrl: string | null;
      currentPrice: number | null;
      previousPrice: number | null;
      category: string | null;
      originalUrl: string | null;
      externalProductId: string | null;
      fetchedAt: string;
    } | null;
  };
}

export function NewProductForm({
  userId,
  marketplaces,
  affiliateAccounts,
  channels,
}: {
  userId: string;
  marketplaces: Marketplace[];
  affiliateAccounts: AffiliateAccount[];
  channels: SocialChannel[];
}) {
  const [isPending, startTransition] = useTransition();

  // Etapa 1: Análise inteligente de link de afiliado
  const [pastedLink, setPastedLink] = useState("");
  const [inspecting, setInspecting] = useState(false);
  const [inspectResult, setInspectResult] = useState<InspectLinkResponse | null>(null);

  // Etapa 2: Dados completos do produto
  const [marketplaceId, setMarketplaceId] = useState(marketplaces[0]?.id ?? "");
  const [affiliateAccountId, setAffiliateAccountId] = useState("");
  const [externalProductId, setExternalProductId] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [originalUrl, setOriginalUrl] = useState("");
  const [affiliateUrl, setAffiliateUrl] = useState("");
  const [currentPrice, setCurrentPrice] = useState("");
  const [previousPrice, setPreviousPrice] = useState("");
  const [priceConfirmed, setPriceConfirmed] = useState(false);
  const [imagePermissionConfirmed, setImagePermissionConfirmed] = useState(false);
  const [dataSource, setDataSource] = useState<ProductDataSource>("manual");
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(new Date().toISOString());
  const [couponCode, setCouponCode] = useState("");
  const [status, setStatus] = useState<ProductStatus>("active");
  const [notes, setNotes] = useState("");

  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadedStoragePath, setUploadedStoragePath] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  // Produto recém-salvo (habilita geração/edição de conteúdo IA e envio para aprovação)
  const [savedProduct, setSavedProduct] = useState<{
    productId: string;
    affiliateLinkId: string | null;
  } | null>(null);

  // Etapa 3: Pacote de 9 conteúdos com IA (Gemini)
  const [contents, setContents] = useState<ProductContentFields>(EMPTY_CONTENT_FIELDS);
  const [generatingAll, setGeneratingAll] = useState(false);
  const [regeneratingField, setRegeneratingField] = useState<AiContentFieldKey | null>(null);
  const [aiModelUsed, setAiModelUsed] = useState<string | null>(null);
  const [aiUsageInfo, setAiUsageInfo] = useState<string | null>(null);
  const [generationSource, setGenerationSource] = useState<"manual" | "gemini" | "hybrid">(
    "manual"
  );
  const [targetChannelId, setTargetChannelId] = useState(channels[0]?.id ?? "");
  const [contentFeedback, setContentFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
    duplicateProductId?: string;
    fieldErrors?: Record<string, string>;
  } | null>(null);

  const selectedMarketplace = useMemo(
    () => marketplaces.find((m) => m.id === marketplaceId) ?? null,
    [marketplaces, marketplaceId]
  );

  const filteredAccounts = useMemo(
    () => affiliateAccounts.filter((acc) => acc.marketplace_id === marketplaceId),
    [affiliateAccounts, marketplaceId]
  );

  const parsedCurrentPrice = useMemo(() => {
    if (!currentPrice.trim()) return null;
    const n = Number(currentPrice.replace(",", ".").trim());
    return Number.isFinite(n) && n >= 0 ? n : null;
  }, [currentPrice]);

  const parsedPreviousPrice = useMemo(() => {
    if (!previousPrice.trim()) return null;
    const n = Number(previousPrice.replace(",", ".").trim());
    return Number.isFinite(n) && n >= 0 ? n : null;
  }, [previousPrice]);

  const discountPercent = useMemo(
    () => calculateDiscountPercent(parsedPreviousPrice, parsedCurrentPrice),
    [parsedPreviousPrice, parsedCurrentPrice]
  );

  async function handleInspectLink() {
    if (!pastedLink.trim()) {
      setFeedback({ ok: false, message: "Cole um link de afiliado antes de analisar." });
      return;
    }

    setInspecting(true);
    setFeedback(null);
    setInspectResult(null);

    try {
      const response = await fetch("/api/products/inspect-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: pastedLink.trim() }),
      });

      const payload = (await response.json()) as InspectLinkResponse;
      setInspectResult(payload);

      if (!payload.ok || !payload.analyzed) {
        setFeedback({
          ok: false,
          message: payload.message ?? "Não foi possível validar o link informado.",
        });
        return;
      }

      // Preserva integralmente o link de afiliado colado
      setAffiliateUrl(payload.analyzed.rawUrl);
      if (payload.marketplace?.id) {
        setMarketplaceId(payload.marketplace.id);
      }
      if (payload.analyzed.externalProductId) {
        setExternalProductId(payload.analyzed.externalProductId);
      }

      const official = payload.officialLookup;
      if (official?.fetched && official.data) {
        if (official.data.title) setTitle(official.data.title);
        if (official.data.description) setDescription(official.data.description);
        if (official.data.category) setCategory(official.data.category);
        if (official.data.originalUrl) {
          setOriginalUrl(official.data.originalUrl);
        } else {
          setOriginalUrl(payload.analyzed.rawUrl);
        }
        if (official.data.currentPrice !== null) {
          setCurrentPrice(String(official.data.currentPrice));
          setPriceConfirmed(true);
        }
        if (official.data.previousPrice !== null) {
          setPreviousPrice(String(official.data.previousPrice));
        }
        if (official.data.imageUrl) {
          setUploadedStoragePath(official.data.imageUrl);
          setImagePreviewUrl(official.data.imageUrl);
        }
        setDataSource("official_api");
        setLastSyncedAt(official.data.fetchedAt);
      } else {
        // Fallback manual transparente sem inventar dados
        setOriginalUrl((prev) => prev || payload.analyzed!.rawUrl);
        setDataSource("manual");
        setLastSyncedAt(new Date().toISOString());
      }
    } catch {
      setFeedback({
        ok: false,
        message: "Erro ao consultar o analisador de links. Você pode continuar com o preenchimento manual.",
      });
    } finally {
      setInspecting(false);
    }
  }

  async function handleImageUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setFeedback({ ok: false, message: "Formato inválido. Use PNG, JPG ou WebP." });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ ok: false, message: "Imagem muito grande. Limite de 10 MB." });
      return;
    }

    setUploadingImage(true);
    setFeedback(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const filePath = `${userId}/products/${Date.now()}-${sanitizeStorageFileName(file.name)}`;
      const { error } = await supabase.storage.from("product-media").upload(filePath, file, {
        cacheControl: "3600",
        upsert: false,
      });

      if (error) {
        setFeedback({
          ok: false,
          message: `Erro ao enviar imagem para o Supabase Storage: ${error.message}`,
        });
        return;
      }

      setUploadedStoragePath(filePath);
      setImagePreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Erro ao enviar imagem.",
      });
    } finally {
      setUploadingImage(false);
    }
  }

  function handleSaveProduct(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await createProductAction({
        marketplace_id: marketplaceId,
        affiliate_account_id: affiliateAccountId || null,
        external_product_id: externalProductId,
        title,
        description,
        category,
        original_url: originalUrl || affiliateUrl,
        affiliate_url: affiliateUrl,
        image_url: uploadedStoragePath,
        original_price: previousPrice || null,
        promo_price: currentPrice || null,
        price_confirmed: priceConfirmed,
        image_permission_confirmed: imagePermissionConfirmed,
        data_source: dataSource,
        coupon_code: couponCode,
        status,
        notes,
      });

      setFeedback({
        ok: result.ok,
        message: result.message,
        duplicateProductId: result.data?.duplicateProductId,
        fieldErrors: result.fieldErrors,
      });

      if (result.ok && result.data) {
        setSavedProduct({
          productId: result.data.productId,
          affiliateLinkId: result.data.affiliateLinkId ?? null,
        });
        setLastSyncedAt(new Date().toISOString());
      }
    });
  }

  async function handleGenerateAllAi() {
    if (!title.trim() || !affiliateUrl.trim() || !selectedMarketplace) {
      setContentFeedback({
        ok: false,
        message: "Preencha pelo menos o nome do produto e o link de afiliado antes de gerar com IA.",
      });
      return;
    }

    setGeneratingAll(true);
    setContentFeedback(null);
    setAiUsageInfo(null);

    try {
      const res = await fetch("/api/ai/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "all",
          product_id: savedProduct?.productId ?? null,
          product: {
            title,
            description: description || null,
            category: category || null,
            marketplaceName: selectedMarketplace.name,
            marketplaceSlug: selectedMarketplace.slug,
            currentPrice: parsedCurrentPrice,
            previousPrice: parsedPreviousPrice,
            discountPercent,
            priceConfirmed,
            couponCode: couponCode || null,
            affiliateUrl,
          },
        }),
      });

      const payload = (await res.json()) as {
        ok: boolean;
        message?: string;
        model?: string;
        content?: ProductContentFields;
        usage?: { inputTokens: number; outputTokens: number; estimatedCostUsd: number };
      };

      if (!payload.ok || !payload.content) {
        setContentFeedback({
          ok: false,
          message: payload.message ?? "Não foi possível gerar os conteúdos com IA.",
        });
        return;
      }

      setContents(payload.content);
      setAiModelUsed(payload.model ?? "gemini-2.5-flash");
      setGenerationSource("gemini");
      if (payload.usage) {
        setAiUsageInfo(
          `Modelo ${payload.model} · ${payload.usage.inputTokens} tokens entrada / ${payload.usage.outputTokens} saída · custo estimado US$ ${payload.usage.estimatedCostUsd.toFixed(6)}`
        );
      }
      setContentFeedback({
        ok: true,
        message:
          "Os 9 conteúdos foram gerados pela IA! Revise, edite se desejar e salve como rascunho ou envie para Aprovações.",
      });
    } catch {
      setContentFeedback({
        ok: false,
        message: "Falha de comunicação ao chamar a IA. Você pode preencher manualmente.",
      });
    } finally {
      setGeneratingAll(false);
    }
  }

  async function handleRegenerateField(field: AiContentFieldKey) {
    if (!title.trim() || !affiliateUrl.trim() || !selectedMarketplace) return;
    setRegeneratingField(field);
    setContentFeedback(null);

    try {
      const res = await fetch("/api/ai/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "field",
          field,
          product_id: savedProduct?.productId ?? null,
          current_text: contents[field],
          product: {
            title,
            description: description || null,
            category: category || null,
            marketplaceName: selectedMarketplace.name,
            marketplaceSlug: selectedMarketplace.slug,
            currentPrice: parsedCurrentPrice,
            previousPrice: parsedPreviousPrice,
            discountPercent,
            priceConfirmed,
            couponCode: couponCode || null,
            affiliateUrl,
          },
        }),
      });

      const payload = (await res.json()) as {
        ok: boolean;
        message?: string;
        value?: string;
        model?: string;
      };

      if (!payload.ok) {
        setContentFeedback({
          ok: false,
          message: payload.message ?? "Não foi possível regenerar este campo.",
        });
        return;
      }

      setContents((prev) => ({ ...prev, [field]: payload.value ?? prev[field] }));
      setAiModelUsed(payload.model ?? aiModelUsed);
      setGenerationSource((prev) => (prev === "manual" ? "hybrid" : prev));
      setContentFeedback({ ok: true, message: "Variação atualizada com sucesso." });
    } catch {
      setContentFeedback({ ok: false, message: "Erro ao regenerar este campo." });
    } finally {
      setRegeneratingField(null);
    }
  }

  function handleSaveContent(sendToApproval: boolean) {
    if (!savedProduct) {
      setContentFeedback({
        ok: false,
        message: "Salve primeiro os dados do produto acima para vincular esta versão de conteúdo.",
      });
      return;
    }

    setContentFeedback(null);
    startTransition(async () => {
      const res = await saveProductContentAction({
        product_id: savedProduct.productId,
        affiliate_link_id: savedProduct.affiliateLinkId,
        status: sendToApproval ? "pending_approval" : "draft",
        generation_source: generationSource,
        ai_model: aiModelUsed,
        ...contents,
        social_channel_id: sendToApproval ? targetChannelId : null,
        send_to_approval: sendToApproval,
      });

      setContentFeedback({ ok: res.ok, message: res.message });
    });
  }

  const preservedEntries = Object.entries(inspectResult?.analyzed?.preservedParams ?? {});

  return (
    <div className="space-y-6">
      {/* ETAPA 1 — Colar Link de Afiliado e Detecção Automática */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-slate-600" />
            <CardTitle>1. Cadastro inteligente por link de afiliado</CardTitle>
          </div>
          <CardDescription>
            Cole o link do Mercado Livre, Shopee ou Amazon. Identificamos automaticamente o
            marketplace, preservamos 100% dos parâmetros de afiliado e consultamos a API oficial
            quando configurada (sem scraping).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="url"
              value={pastedLink}
              onChange={(e) => setPastedLink(e.target.value)}
              placeholder="Cole aqui o link de afiliado (Mercado Livre, Shopee ou Amazon)..."
              className="flex-1"
            />
            <Button
              type="button"
              onClick={handleInspectLink}
              disabled={inspecting}
              className="shrink-0"
            >
              {inspecting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analisando...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Analisar link
                </>
              )}
            </Button>
          </div>

          {inspectResult?.analyzed ? (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">
                  {inspectResult.analyzed.marketplaceName ?? "Não identificado"}
                </Badge>
                {inspectResult.analyzed.externalProductId ? (
                  <Badge tone="info">ID: {inspectResult.analyzed.externalProductId}</Badge>
                ) : null}
                {inspectResult.analyzed.isShortLink ? (
                  <Badge tone="warning">Link encurtado preservado</Badge>
                ) : null}
                <Badge tone={inspectResult.officialLookup?.fetched ? "success" : "neutral"}>
                  {inspectResult.officialLookup?.fetched
                    ? "Dados obtidos via API oficial"
                    : "Preenchimento manual ativo"}
                </Badge>
              </div>

              {inspectResult.officialLookup?.reason ? (
                <p className="text-xs leading-relaxed text-slate-600">
                  {inspectResult.officialLookup.reason}
                </p>
              ) : null}

              {preservedEntries.length > 0 ? (
                <div>
                  <p className="text-[11px] font-medium text-slate-500">
                    Parâmetros e identificadores de afiliado preservados integralmente:
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {preservedEntries.map(([key, val]) => (
                      <code
                        key={key}
                        className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200"
                      >
                        {key}={val.length > 24 ? `${val.slice(0, 24)}…` : val}
                      </code>
                    ))}
                  </div>
                </div>
              ) : null}

              {inspectResult.analyzed.complianceNotice ? (
                <p className="flex items-start gap-1.5 text-[11px] text-emerald-800">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>{inspectResult.analyzed.complianceNotice}</span>
                </p>
              ) : null}

              {inspectResult.duplicateProduct ? (
                <Alert tone="warning" title="Produto já cadastrado — duplicidade prevenida">
                  <p>
                    Encontramos o produto{" "}
                    <strong>{inspectResult.duplicateProduct.title}</strong> já salvo na sua conta
                    ({inspectResult.duplicateProduct.contents_count} versão(ões) de conteúdo). Um
                    mesmo produto pode ter vários conteúdos e artes sem criar cadastro duplicado.
                  </p>
                  <div className="mt-2">
                    <Link
                      href={`/estudio?product=${inspectResult.duplicateProduct.id}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-900"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Abrir no Estúdio para criar nova versão / arte
                    </Link>
                  </div>
                </Alert>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* ETAPA 2 — Informações Completas do Produto */}
      <form onSubmit={handleSaveProduct} className="space-y-6">
        {feedback ? (
          <Alert tone={feedback.ok ? "success" : "danger"}>
            <p>{feedback.message}</p>
            {feedback.duplicateProductId ? (
              <Link
                href={`/estudio?product=${feedback.duplicateProductId}`}
                className="mt-2 inline-flex font-semibold underline"
              >
                Abrir produto existente no Estúdio de criação →
              </Link>
            ) : null}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>2. Informações do produto</CardTitle>
              <CardDescription>
                Preencha somente dados reais e confirmados. Nunca invente preços, descontos ou
                cupons ausentes.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="marketplace_id" className="mb-1.5">
                    Marketplace *
                  </Label>
                  <Select
                    id="marketplace_id"
                    value={marketplaceId}
                    onChange={(e) => {
                      setMarketplaceId(e.target.value);
                      setAffiliateAccountId("");
                    }}
                    required
                  >
                    {marketplaces.map((mkt) => (
                      <option key={mkt.id} value={mkt.id}>
                        {mkt.name} ({mkt.code})
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <Label htmlFor="affiliate_account_id" className="mb-1.5">
                    Conta de afiliado (opcional)
                  </Label>
                  <Select
                    id="affiliate_account_id"
                    value={affiliateAccountId}
                    onChange={(e) => setAffiliateAccountId(e.target.value)}
                  >
                    <option value="">Sem conta vinculada</option>
                    {filteredAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.account_label} ({acc.affiliate_tag})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div>
                <Label htmlFor="title" className="mb-1.5">
                  Nome do produto *
                </Label>
                <Input
                  id="title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Nome fiel do produto"
                  required
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <Label htmlFor="category" className="mb-1.5">
                    Categoria
                  </Label>
                  <Input
                    id="category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="Ex.: Casa, Eletrônicos"
                  />
                </div>
                <div>
                  <Label htmlFor="external_product_id" className="mb-1.5">
                    ID externo (MLB / ASIN / Shopee)
                  </Label>
                  <Input
                    id="external_product_id"
                    value={externalProductId}
                    onChange={(e) => setExternalProductId(e.target.value)}
                    placeholder="Detectado automaticamente"
                  />
                </div>
                <div>
                  <Label htmlFor="status" className="mb-1.5">
                    Status
                  </Label>
                  <Select
                    id="status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ProductStatus)}
                  >
                    <option value="active">Ativo</option>
                    <option value="draft">Rascunho</option>
                    <option value="paused">Pausado</option>
                  </Select>
                </div>
              </div>

              <div>
                <Label htmlFor="affiliate_url" className="mb-1.5">
                  Link de afiliado (preservado integralmente) *
                </Label>
                <Input
                  id="affiliate_url"
                  type="url"
                  value={affiliateUrl}
                  onChange={(e) => setAffiliateUrl(e.target.value)}
                  placeholder="https://..."
                  required
                />
              </div>

              <div>
                <Label htmlFor="original_url" className="mb-1.5">
                  Link original do produto no marketplace *
                </Label>
                <Input
                  id="original_url"
                  type="url"
                  value={originalUrl}
                  onChange={(e) => setOriginalUrl(e.target.value)}
                  placeholder="https://www.mercadolivre.com.br/..."
                  required
                />
              </div>

              {/* Preços e desconto calculado */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                  <div>
                    <Label htmlFor="current_price" className="mb-1.5">
                      Preço atual (R$)
                    </Label>
                    <Input
                      id="current_price"
                      type="text"
                      inputMode="decimal"
                      value={currentPrice}
                      onChange={(e) => setCurrentPrice(e.target.value)}
                      placeholder="129,90"
                    />
                  </div>
                  <div>
                    <Label htmlFor="previous_price" className="mb-1.5">
                      Preço anterior (se comprovado)
                    </Label>
                    <Input
                      id="previous_price"
                      type="text"
                      inputMode="decimal"
                      value={previousPrice}
                      onChange={(e) => setPreviousPrice(e.target.value)}
                      placeholder="199,90"
                    />
                  </div>
                  <div>
                    <Label className="mb-1.5">Desconto calculado</Label>
                    <div className="flex h-10 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-emerald-700">
                      {discountPercent !== null ? `-${discountPercent}%` : "—"}
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="coupon_code" className="mb-1.5">
                      Cupom disponível
                    </Label>
                    <Input
                      id="coupon_code"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      placeholder="Somente se ativo"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={priceConfirmed}
                    onChange={(e) => setPriceConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    Confirmo que o preço atual (e anterior, se informado) foi verificado neste
                    momento e pode ser usado pela IA e pelo Estúdio de criação.
                  </span>
                </label>
              </div>

              <div>
                <Label htmlFor="description" className="mb-1.5">
                  Descrição factual do produto
                </Label>
                <Textarea
                  id="description"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Descreva apenas especificações e detalhes verificados..."
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>Última atualização: {formatDateTimeBR(lastSyncedAt)}</span>
                <span>Origem: {dataSource === "official_api" ? "API oficial" : "Preenchimento manual"}</span>
              </div>
            </CardContent>
          </Card>

          {/* Imagem + Salvar */}
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Imagem do produto</CardTitle>
                <CardDescription>Armazenada no bucket privado Supabase Storage</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex h-48 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50">
                  {imagePreviewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={imagePreviewUrl}
                      alt="Prévia do achadinho"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="text-center text-slate-400">
                      <ImagePlus className="mx-auto h-8 w-8" />
                      <p className="mt-1 text-xs">PNG, JPG ou WebP até 10 MB</p>
                    </div>
                  )}
                </div>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageUpload}
                  disabled={uploadingImage}
                  className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-200"
                />
                <label className="flex items-start gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={imagePermissionConfirmed}
                    onChange={(e) => setImagePermissionConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  />
                  <span>
                    Confirmo permissão de uso desta imagem conforme as políticas do marketplace para
                    uso nas artes do Estúdio.
                  </span>
                </label>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Notas internas</CardTitle>
              </CardHeader>
              <CardContent>
                <Textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Observações privadas..."
                />
              </CardContent>
            </Card>

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={isPending || uploadingImage || Boolean(savedProduct)}
            >
              {savedProduct ? (
                <>
                  <CheckCircle2 className="h-4 w-4" />
                  Produto salvo no Supabase
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  {isPending ? "Salvando produto..." : "Salvar achadinho"}
                </>
              )}
            </Button>

            {savedProduct ? (
              <div className="flex flex-col gap-2">
                <Link
                  href={`/estudio?product=${savedProduct.productId}`}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  Abrir este produto no Estúdio de criação (Artes)
                </Link>
              </div>
            ) : null}
          </div>
        </div>
      </form>

      {/* ETAPA 3 — Inteligência Artificial (9 conteúdos editáveis + regeneração individual) */}
      <Card>
        <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-slate-700" />
              <CardTitle>3. Geração de conteúdo com Inteligência Artificial (Gemini)</CardTitle>
            </div>
            <CardDescription>
              Gere os 9 formatos automaticamente a partir dos dados confirmados, edite livremente ou
              regenere qualquer campo de forma individual.
            </CardDescription>
          </div>
          <Button
            type="button"
            onClick={handleGenerateAllAi}
            disabled={generatingAll || !title.trim() || !affiliateUrl.trim()}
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
        </CardHeader>

        <CardContent className="space-y-5">
          {!savedProduct ? (
            <Alert tone="info">
              Você já pode testar a geração e edição dos textos agora; para salvar a versão no banco
              e encaminhar para Aprovações, clique primeiro em <strong>Salvar achadinho</strong>{" "}
              acima.
            </Alert>
          ) : null}

          {contentFeedback ? (
            <Alert tone={contentFeedback.ok ? "success" : "danger"}>
              {contentFeedback.message}
            </Alert>
          ) : null}

          {aiUsageInfo ? (
            <p className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-[11px] text-slate-600">
              {aiUsageInfo}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {AI_CONTENT_FIELDS.map((field) => {
              const isFieldRegenerating = regeneratingField === field.key;
              return (
                <div
                  key={field.key}
                  className="space-y-2 rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <Label htmlFor={`ai_${field.key}`} className="text-slate-900">
                        {field.label}
                      </Label>
                      <p className="text-[11px] text-slate-500">{field.description}</p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isFieldRegenerating || generatingAll || !title.trim()}
                      onClick={() => handleRegenerateField(field.key)}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isFieldRegenerating ? "animate-spin" : ""}`}
                      />
                      Gerar novamente
                    </Button>
                  </div>
                  <Textarea
                    id={`ai_${field.key}`}
                    rows={field.rows}
                    value={contents[field.key]}
                    onChange={(e) => {
                      const val = e.target.value;
                      setContents((prev) => ({ ...prev, [field.key]: val }));
                      setGenerationSource((prev) => (prev === "gemini" ? "hybrid" : prev));
                    }}
                    placeholder={`Edite manualmente ou gere com IA (${field.channelHint})...`}
                  />
                </div>
              );
            })}
          </div>

          {/* Salvar rascunho / Enviar para aprovação */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="sm:w-72">
              <Label className="mb-1.5">Canal de destino para fila de aprovação</Label>
              <Select
                value={targetChannelId}
                onChange={(e) => setTargetChannelId(e.target.value)}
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
                disabled={isPending || !savedProduct}
                onClick={() => handleSaveContent(false)}
              >
                <Save className="h-4 w-4" />
                Salvar rascunho
              </Button>
              <Button
                type="button"
                disabled={isPending || !savedProduct}
                onClick={() => handleSaveContent(true)}
              >
                <Send className="h-4 w-4" />
                Salvar e enviar para Aprovações
              </Button>
            </div>
          </div>

          <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            Nenhum conteúdo é publicado automaticamente na Fase 2. Todo material passa pela Central
            de Aprovação.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
