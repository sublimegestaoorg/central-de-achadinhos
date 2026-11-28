"use client";

import { useMemo, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Save, Sparkles } from "lucide-react";
import {
  Alert,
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
import { createProductAction } from "@/app/(app)/actions";
import { useBrand } from "@/components/brand-provider";
import { renderPublicationTemplate } from "@/lib/brand";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatCurrency, sanitizeStorageFileName } from "@/lib/utils";
import type { AffiliateAccount, Marketplace, ProductStatus, SocialChannel } from "@/types/database";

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
  const router = useRouter();
  const brand = useBrand();
  const [isPending, startTransition] = useTransition();

  const [marketplaceId, setMarketplaceId] = useState(marketplaces[0]?.id ?? "");
  const [affiliateAccountId, setAffiliateAccountId] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [originalUrl, setOriginalUrl] = useState("");
  const [affiliateUrl, setAffiliateUrl] = useState("");
  const [originalPrice, setOriginalPrice] = useState("");
  const [promoPrice, setPromoPrice] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [status, setStatus] = useState<ProductStatus>("active");
  const [notes, setNotes] = useState("");
  const [utmSource, setUtmSource] = useState("instagram");
  const [utmCampaign, setUtmCampaign] = useState("");

  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadedStoragePath, setUploadedStoragePath] = useState<string | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const [createJob, setCreateJob] = useState(false);
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "");
  const [publicationStatus, setPublicationStatus] = useState<"pending_approval" | "draft">(
    "pending_approval"
  );
  const [caption, setCaption] = useState("");

  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
    fieldErrors?: Record<string, string>;
  } | null>(null);

  const filteredAccounts = useMemo(
    () => affiliateAccounts.filter((acc) => acc.marketplace_id === marketplaceId),
    [affiliateAccounts, marketplaceId]
  );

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

  function applyTemplate(templateId: string) {
    const template = brand.publicationTemplates.find((tpl) => tpl.id === templateId);
    if (!template) return;

    const parsedOriginal = originalPrice ? Number(originalPrice.replace(",", ".")) : null;
    const parsedPromo = promoPrice ? Number(promoPrice.replace(",", ".")) : null;

    setCaption(
      renderPublicationTemplate(template, {
        titulo: title || "[Título do achadinho]",
        preco_original: formatCurrency(parsedOriginal),
        preco_promocional: formatCurrency(parsedPromo ?? parsedOriginal),
        cupom: couponCode,
        link: affiliateUrl,
      })
    );
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const result = await createProductAction({
        marketplace_id: marketplaceId,
        affiliate_account_id: affiliateAccountId || null,
        title,
        description,
        category,
        original_url: originalUrl,
        affiliate_url: affiliateUrl,
        image_url: uploadedStoragePath,
        original_price: originalPrice || null,
        promo_price: promoPrice || null,
        coupon_code: couponCode,
        status,
        notes,
        utm_source: utmSource,
        utm_campaign: utmCampaign,
        create_publication_job: createJob,
        social_channel_id: createJob ? channelId : null,
        publication_caption: createJob ? caption : "",
        publication_status: publicationStatus,
      });

      setFeedback(result);
      if (result.ok) {
        router.push("/produtos");
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Dados principais */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Dados do achadinho</CardTitle>
            <CardDescription>
              Cadastre ofertas reais com link oficial de afiliado. Sem scraping automático.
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
                Título do produto *
              </Label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Fone Bluetooth com Cancelamento de Ruído"
                required
              />
              {feedback?.fieldErrors?.title ? (
                <p className="mt-1 text-xs text-red-600">{feedback.fieldErrors.title}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="category" className="mb-1.5">
                  Categoria
                </Label>
                <Input
                  id="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Ex.: Casa, Eletrônicos, Beleza"
                />
              </div>
              <div>
                <Label htmlFor="status" className="mb-1.5">
                  Status inicial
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
              <Label htmlFor="original_url" className="mb-1.5">
                URL oficial do produto no marketplace *
              </Label>
              <Input
                id="original_url"
                type="url"
                value={originalUrl}
                onChange={(e) => setOriginalUrl(e.target.value)}
                placeholder="https://www.mercadolivre.com.br/..."
                required
              />
              {feedback?.fieldErrors?.original_url ? (
                <p className="mt-1 text-xs text-red-600">{feedback.fieldErrors.original_url}</p>
              ) : null}
            </div>

            <div>
              <Label htmlFor="affiliate_url" className="mb-1.5">
                Link de afiliado *
              </Label>
              <Input
                id="affiliate_url"
                type="url"
                value={affiliateUrl}
                onChange={(e) => setAffiliateUrl(e.target.value)}
                placeholder="https://meli.la/... ou https://amzn.to/... ou https://shope.ee/..."
                required
              />
              {feedback?.fieldErrors?.affiliate_url ? (
                <p className="mt-1 text-xs text-red-600">{feedback.fieldErrors.affiliate_url}</p>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <Label htmlFor="original_price" className="mb-1.5">
                  Preço original (R$)
                </Label>
                <Input
                  id="original_price"
                  type="text"
                  inputMode="decimal"
                  value={originalPrice}
                  onChange={(e) => setOriginalPrice(e.target.value)}
                  placeholder="199,90"
                />
              </div>
              <div>
                <Label htmlFor="promo_price" className="mb-1.5">
                  Preço promocional (R$)
                </Label>
                <Input
                  id="promo_price"
                  type="text"
                  inputMode="decimal"
                  value={promoPrice}
                  onChange={(e) => setPromoPrice(e.target.value)}
                  placeholder="129,90"
                />
                {feedback?.fieldErrors?.promo_price ? (
                  <p className="mt-1 text-xs text-red-600">{feedback.fieldErrors.promo_price}</p>
                ) : null}
              </div>
              <div>
                <Label htmlFor="coupon_code" className="mb-1.5">
                  Cupom (opcional)
                </Label>
                <Input
                  id="coupon_code"
                  value={couponCode}
                  onChange={(e) => setCouponCode(e.target.value)}
                  placeholder="EXEMPLO10"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="description" className="mb-1.5">
                Descrição / destaques da oferta
              </Label>
              <Textarea
                id="description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Principais diferenciais, observações de frete ou validade da oferta..."
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="utm_source" className="mb-1.5">
                  UTM Source (opcional)
                </Label>
                <Input
                  id="utm_source"
                  value={utmSource}
                  onChange={(e) => setUtmSource(e.target.value)}
                  placeholder="instagram"
                />
              </div>
              <div>
                <Label htmlFor="utm_campaign" className="mb-1.5">
                  UTM Campaign (opcional)
                </Label>
                <Input
                  id="utm_campaign"
                  value={utmCampaign}
                  onChange={(e) => setUtmCampaign(e.target.value)}
                  placeholder="achadinhos-semana"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="notes" className="mb-1.5">
                Notas internas
              </Label>
              <Textarea
                id="notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observações privadas visíveis apenas para você..."
              />
            </div>
          </CardContent>
        </Card>

        {/* Coluna lateral: Imagem e Envio para aprovação */}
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
              {uploadingImage ? (
                <p className="text-xs text-slate-500">Enviando imagem para o Storage...</p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Preparar publicação</CardTitle>
              <CardDescription>
                Opcionalmente envie já para a Central de Aprovação
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={createJob}
                  onChange={(e) => setCreateJob(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Criar publicação vinculada
              </label>

              {createJob ? (
                <>
                  <div>
                    <Label htmlFor="social_channel_id" className="mb-1.5">
                      Canal de destino
                    </Label>
                    <Select
                      id="social_channel_id"
                      value={channelId}
                      onChange={(e) => setChannelId(e.target.value)}
                    >
                      {channels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          {ch.name}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div>
                    <Label htmlFor="publication_status" className="mb-1.5">
                      Destino inicial
                    </Label>
                    <Select
                      id="publication_status"
                      value={publicationStatus}
                      onChange={(e) =>
                        setPublicationStatus(e.target.value as "pending_approval" | "draft")
                      }
                    >
                      <option value="pending_approval">Enviar para Central de Aprovação</option>
                      <option value="draft">Salvar como rascunho</option>
                    </Select>
                  </div>

                  {brand.publicationTemplates.length > 0 ? (
                    <div>
                      <Label htmlFor="apply_template" className="mb-1.5">
                        Aplicar modelo de publicação
                      </Label>
                      <div className="flex gap-2">
                        <Select
                          id="apply_template"
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) applyTemplate(e.target.value);
                          }}
                        >
                          <option value="">Selecionar modelo salvo...</option>
                          {brand.publicationTemplates.map((tpl) => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.name}
                            </option>
                          ))}
                        </Select>
                        <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                          <Sparkles className="h-4 w-4" />
                        </span>
                      </div>
                    </div>
                  ) : null}

                  <div>
                    <Label htmlFor="caption" className="mb-1.5">
                      Legenda
                    </Label>
                    <Textarea
                      id="caption"
                      rows={5}
                      value={caption}
                      onChange={(e) => setCaption(e.target.value)}
                      placeholder="Escreva a legenda da oferta incluindo aviso de link de afiliado..."
                    />
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          <Button type="submit" size="lg" className="w-full" disabled={isPending || uploadingImage}>
            <Save className="h-4 w-4" />
            {isPending ? "Salvando achadinho..." : "Salvar achadinho"}
          </Button>
        </div>
      </div>
    </form>
  );
}
