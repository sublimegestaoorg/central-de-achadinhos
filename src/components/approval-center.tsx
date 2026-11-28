"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import {
  Bookmark,
  Check,
  CheckSquare,
  Edit3,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  X,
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
  createPublicationJobAction,
  reviewPublicationJobAction,
  updatePublicationJobCaptionAction,
} from "@/app/(app)/actions";
import { formatDateTimeBR } from "@/lib/utils";
import type {
  AiContentFieldKey,
  PublicationJobStatus,
  SocialChannel,
  SocialChannelType,
} from "@/types/database";

export interface ApprovalJobItem {
  id: string;
  product_id: string;
  status: PublicationJobStatus;
  caption: string;
  template_name: string | null;
  scheduled_for: string | null;
  rejection_reason: string | null;
  created_at: string;
  product_title: string;
  product_description: string | null;
  product_price_confirmed: boolean;
  product_promo_price: number | null;
  product_original_price: number | null;
  product_discount_percent: number | null;
  product_coupon_code: string | null;
  marketplace_name: string;
  marketplace_slug: string;
  affiliate_url: string | null;
  channel_name: string;
  channel_type: SocialChannelType | null;
  signedCreativeUrl: string | null;
}

export interface ProductSelectItem {
  id: string;
  title: string;
  affiliate_link_id: string | null;
}

const FILTER_TABS: Array<{
  key: "pending_approval" | "approved" | "saved_for_future" | "draft" | "rejected" | "all";
  label: string;
}> = [
  { key: "pending_approval", label: "Aguardando aprovação" },
  { key: "approved", label: "Aprovadas" },
  { key: "saved_for_future", label: "Salvas para futuro" },
  { key: "draft", label: "Rascunhos" },
  { key: "rejected", label: "Rejeitadas" },
  { key: "all", label: "Todas" },
];

function channelTypeToAiField(channelType: SocialChannelType | null): AiContentFieldKey {
  if (channelType === "instagram_business_stories") return "instagram_stories_text";
  if (channelType === "whatsapp_business_status") return "whatsapp_status_text";
  if (channelType === "whatsapp_business_group" || channelType === "whatsapp_official_api") {
    return "whatsapp_group_message";
  }
  return "instagram_caption";
}

export function ApprovalCenter({
  jobs,
  products,
  channels,
}: {
  jobs: ApprovalJobItem[];
  products: ProductSelectItem[];
  channels: SocialChannel[];
}) {
  const [tab, setTab] = useState<
    "pending_approval" | "approved" | "saved_for_future" | "draft" | "rejected" | "all"
  >("pending_approval");
  const [showCreate, setShowCreate] = useState(false);
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "");
  const [caption, setCaption] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const visibleJobs = useMemo(() => {
    if (tab === "all") return jobs;
    return jobs.filter((job) => job.status === tab);
  }, [jobs, tab]);

  function handleCreateJob(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);
    const chosenProduct = products.find((p) => p.id === productId);

    startTransition(async () => {
      const res = await createPublicationJobAction({
        product_id: productId,
        affiliate_link_id: chosenProduct?.affiliate_link_id ?? null,
        social_channel_id: channelId,
        caption,
        status: "pending_approval",
        scheduled_for: scheduledFor,
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setCaption("");
        setScheduledFor("");
        setShowCreate(false);
        setTab("pending_approval");
      }
    });
  }

  function handleDecision(
    jobId: string,
    decision: "approved" | "rejected" | "draft" | "saved_for_future",
    reason?: string
  ) {
    setFeedback(null);
    startTransition(async () => {
      const res = await reviewPublicationJobAction({
        jobId,
        decision,
        rejectionReason: reason,
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setRejectingId(null);
        setRejectionReason("");
      }
    });
  }

  function handleSaveEdit(jobId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await updatePublicationJobCaptionAction(jobId, editingText);
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setEditingId(null);
        setEditingText("");
      }
    });
  }

  async function handleRegenerateJobCaption(job: ApprovalJobItem) {
    if (!job.affiliate_url) {
      setFeedback({
        ok: false,
        message: "Este item não possui link de afiliado associado para regeneração via IA.",
      });
      return;
    }

    setRegeneratingId(job.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/ai/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "field",
          field: channelTypeToAiField(job.channel_type),
          product_id: job.product_id,
          current_text: job.caption,
          product: {
            title: job.product_title,
            description: job.product_description,
            marketplaceName: job.marketplace_name,
            marketplaceSlug: job.marketplace_slug,
            currentPrice: job.product_promo_price,
            previousPrice: job.product_original_price,
            discountPercent: job.product_discount_percent,
            priceConfirmed: job.product_price_confirmed,
            couponCode: job.product_coupon_code,
            affiliateUrl: job.affiliate_url,
          },
        }),
      });

      const payload = (await res.json()) as { ok: boolean; value?: string; message?: string };
      if (!payload.ok || !payload.value) {
        setFeedback({
          ok: false,
          message: payload.message ?? "Não foi possível gerar nova sugestão com IA.",
        });
        return;
      }

      setEditingId(job.id);
      setEditingText(payload.value);
      setFeedback({
        ok: true,
        message: "Nova sugestão gerada pela IA! Revise o texto abaixo e clique em Salvar edição.",
      });
    } catch {
      setFeedback({ ok: false, message: "Erro ao regenerar legenda com IA." });
    } finally {
      setRegeneratingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <Alert tone="info" title="Trava de aprovação humana obrigatória">
        Nenhum conteúdo é publicado sem aprovação humana explícita. Qualquer edição feita após a
        aprovação invalida automaticamente a aprovação anterior (via hash SHA-256 e trigger no
        banco) e exige nova aprovação antes de publicar ou agendar.
      </Alert>

      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map((item) => {
            const count =
              item.key === "all"
                ? jobs.length
                : jobs.filter((j) => j.status === item.key).length;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === item.key
                    ? "bg-brand-primary text-brand-primary-foreground"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                {item.label} ({count})
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          size="sm"
          onClick={() => setShowCreate((v) => !v)}
          disabled={products.length === 0 || channels.length === 0}
        >
          <Plus className="h-4 w-4" />
          Nova oferta para aprovação
        </Button>
      </div>

      {showCreate ? (
        <Card>
          <CardHeader>
            <CardTitle>Submeter publicação para revisão</CardTitle>
            <CardDescription>
              Crie um item real na fila de aprovação vinculado a um produto e canal.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateJob} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <Label className="mb-1.5">Produto *</Label>
                  <Select
                    value={productId}
                    onChange={(e) => setProductId(e.target.value)}
                    required
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5">Canal *</Label>
                  <Select
                    value={channelId}
                    onChange={(e) => setChannelId(e.target.value)}
                    required
                  >
                    {channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label className="mb-1.5">Previsão de agendamento (opcional)</Label>
                  <Input
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label className="mb-1.5">Legenda proposta *</Label>
                <Textarea
                  rows={4}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Digite o texto da publicação para revisão..."
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancelar
                </Button>
                <Button type="submit" disabled={isPending}>
                  Enviar para aprovação
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {visibleJobs.length === 0 ? (
        <EmptyState
          icon={<CheckSquare className="h-6 w-6" />}
          title="Nenhum item nesta fila"
          description={
            products.length === 0
              ? "Cadastre um achadinho primeiro para começar a enviar ofertas à Central de Aprovação."
              : "Não há publicações com este status no momento."
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleJobs.map((job) => (
            <Card key={job.id}>
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {job.product_title}
                      </h3>
                      <Badge tone="brand">{job.channel_name}</Badge>
                      {job.template_name ? (
                        <Badge tone="neutral">{job.template_name}</Badge>
                      ) : null}
                      <Badge
                        tone={
                          job.status === "approved" || job.status === "published"
                            ? "success"
                            : job.status === "pending_approval"
                              ? "warning"
                              : job.status === "saved_for_future"
                                ? "info"
                                : job.status === "rejected" || job.status === "failed"
                                  ? "danger"
                                  : "neutral"
                        }
                      >
                        {job.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {job.marketplace_name} · Criado em {formatDateTimeBR(job.created_at)}
                      {job.scheduled_for
                        ? ` · Previsto para ${formatDateTimeBR(job.scheduled_for)}`
                        : ""}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                  {job.signedCreativeUrl ? (
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={job.signedCreativeUrl}
                        alt={`Arte de ${job.product_title}`}
                        className="max-h-56 w-full object-contain"
                      />
                    </div>
                  ) : null}

                  <div className={job.signedCreativeUrl ? "md:col-span-3" : "md:col-span-4"}>
                    {editingId === job.id ? (
                      <div className="space-y-2">
                        <Textarea
                          rows={6}
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingId(null)}
                          >
                            Cancelar
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            disabled={isPending}
                            onClick={() => handleSaveEdit(job.id)}
                          >
                            <Save className="h-3.5 w-3.5" />
                            Salvar edição
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="whitespace-pre-wrap rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm text-slate-800">
                        {job.caption}
                      </div>
                    )}
                  </div>
                </div>

                {job.rejection_reason ? (
                  <Alert tone="danger" title="Motivo da rejeição">
                    {job.rejection_reason}
                  </Alert>
                ) : null}

                {rejectingId === job.id ? (
                  <div className="space-y-2 rounded-lg border border-red-200 bg-red-50/40 p-3">
                    <Label>Motivo da rejeição</Label>
                    <Input
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder="Ex.: Falta aviso de link de afiliado ou preço alterado"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setRejectingId(null)}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={isPending}
                        onClick={() => handleDecision(job.id, "rejected", rejectionReason)}
                      >
                        Confirmar rejeição
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    {job.status !== "approved" ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isPending}
                        onClick={() => handleDecision(job.id, "approved")}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Aprovar
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPending}
                      onClick={() => {
                        setEditingId(job.id);
                        setEditingText(job.caption);
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar
                    </Button>

                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isPending || regeneratingId === job.id}
                      onClick={() => handleRegenerateJobCaption(job)}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${regeneratingId === job.id ? "animate-spin" : ""}`}
                      />
                      Gerar novamente
                    </Button>

                    {job.status !== "saved_for_future" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => handleDecision(job.id, "saved_for_future")}
                      >
                        <Bookmark className="h-3.5 w-3.5" />
                        Salvar para futuro
                      </Button>
                    ) : null}

                    {job.status !== "rejected" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => setRejectingId(job.id)}
                      >
                        <X className="h-3.5 w-3.5 text-red-600" />
                        Rejeitar
                      </Button>
                    ) : null}

                    {job.status !== "draft" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => handleDecision(job.id, "draft")}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Rascunho
                      </Button>
                    ) : null}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
