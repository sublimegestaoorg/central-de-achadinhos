"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { Check, CheckSquare, Plus, RotateCcw, X } from "lucide-react";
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
} from "@/app/(app)/actions";
import { formatDateTimeBR } from "@/lib/utils";
import type { PublicationJobStatus, SocialChannel } from "@/types/database";

export interface ApprovalJobItem {
  id: string;
  status: PublicationJobStatus;
  caption: string;
  scheduled_for: string | null;
  rejection_reason: string | null;
  created_at: string;
  product_title: string;
  channel_name: string;
}

export interface ProductSelectItem {
  id: string;
  title: string;
  affiliate_link_id: string | null;
}

const FILTER_TABS: Array<{ key: "pending_approval" | "approved" | "draft" | "rejected" | "all"; label: string }> = [
  { key: "pending_approval", label: "Aguardando aprovação" },
  { key: "approved", label: "Aprovadas" },
  { key: "draft", label: "Rascunhos" },
  { key: "rejected", label: "Rejeitadas" },
  { key: "all", label: "Todas" },
];

export function ApprovalCenter({
  jobs,
  products,
  channels,
}: {
  jobs: ApprovalJobItem[];
  products: ProductSelectItem[];
  channels: SocialChannel[];
}) {
  const [tab, setTab] = useState<"pending_approval" | "approved" | "draft" | "rejected" | "all">(
    "pending_approval"
  );
  const [showCreate, setShowCreate] = useState(false);
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [channelId, setChannelId] = useState(channels[0]?.id ?? "");
  const [caption, setCaption] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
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
    decision: "approved" | "rejected" | "draft",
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

  return (
    <div className="space-y-6">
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
                      <Badge
                        tone={
                          job.status === "approved" || job.status === "published"
                            ? "success"
                            : job.status === "pending_approval"
                              ? "warning"
                              : job.status === "rejected" || job.status === "failed"
                                ? "danger"
                                : "neutral"
                        }
                      >
                        {job.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Criado em {formatDateTimeBR(job.created_at)}
                      {job.scheduled_for ? ` · Previsto para ${formatDateTimeBR(job.scheduled_for)}` : ""}
                    </p>
                  </div>
                </div>

                <div className="whitespace-pre-wrap rounded-lg border border-slate-100 bg-slate-50 p-3 text-sm text-slate-800">
                  {job.caption}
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
                        Aprovar oferta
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
                        Devolver para rascunho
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
