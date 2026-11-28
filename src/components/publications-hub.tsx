"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileClock,
  Loader2,
  MessageCircle,
  Play,
  RefreshCw,
  Send,
  XCircle,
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
  Select,
} from "@/components/ui/primitives";
import {
  cancelScheduledPublicationAction,
  retryFailedPublicationAction,
  schedulePublicationJobAction,
} from "@/app/(app)/actions";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import type { PublicationJobStatus, SocialPlatform } from "@/types/database";

export interface PublicationHubJob {
  id: string;
  status: PublicationJobStatus;
  caption: string;
  media_type: string;
  scheduled_for: string | null;
  published_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  external_post_id: string | null;
  error_message: string | null;
  created_at: string;
  product_id: string;
  product_title: string;
  marketplace_id: string;
  marketplace_name: string;
  channel_id: string;
  channel_name: string;
  channel_platform: SocialPlatform;
  attempt_count: number;
  max_attempts: number;
}

export interface PublicationHubLog {
  id: string;
  level: string;
  event_type: string;
  message: string;
  created_at: string;
}

const STATUS_BADGE: Record<
  PublicationJobStatus,
  { label: string; tone: "neutral" | "success" | "warning" | "danger" | "info" }
> = {
  draft: { label: "Rascunho", tone: "neutral" },
  pending_approval: { label: "Pendente", tone: "warning" },
  approved: { label: "Aprovada", tone: "info" },
  scheduled: { label: "Agendada", tone: "info" },
  saved_for_future: { label: "Salva p/ futuro", tone: "neutral" },
  publishing: { label: "Em processamento", tone: "warning" },
  published: { label: "Concluída", tone: "success" },
  failed: { label: "Com erro", tone: "danger" },
  rejected: { label: "Rejeitada", tone: "danger" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

export function PublicationsHub({
  jobs,
  logs,
  marketplaces,
  channels,
}: {
  jobs: PublicationHubJob[];
  logs: PublicationHubLog[];
  marketplaces: Array<{ id: string; name: string }>;
  channels: Array<{ id: string; name: string }>;
}) {
  const router = useRouter();
  const [marketplaceFilter, setMarketplaceFilter] = useState("all");
  const [channelFilter, setChannelFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [productSearch, setProductSearch] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [scheduleInputs, setScheduleInputs] = useState<Record<string, string>>({});
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [runningWorker, setRunningWorker] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const stats = useMemo(() => {
    const pending = jobs.filter((j) =>
      ["draft", "pending_approval", "saved_for_future"].includes(j.status)
    ).length;
    const approved = jobs.filter((j) => j.status === "approved").length;
    const scheduled = jobs.filter((j) => j.status === "scheduled").length;
    const processing = jobs.filter((j) => j.status === "publishing").length;
    const completed = jobs.filter((j) => j.status === "published").length;
    const errored = jobs.filter((j) => j.status === "failed").length;
    const finishedTotal = completed + errored;
    const successRate =
      finishedTotal > 0 ? Math.round((completed / finishedTotal) * 100) : null;
    return { pending, approved, scheduled, processing, completed, errored, successRate };
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return jobs.filter((j) => {
      if (marketplaceFilter !== "all" && j.marketplace_id !== marketplaceFilter) return false;
      if (channelFilter !== "all" && j.channel_id !== channelFilter) return false;
      if (statusFilter !== "all" && j.status !== statusFilter) return false;
      if (q && !j.product_title.toLowerCase().includes(q)) return false;
      if (dateFilter) {
        const refDate = (j.scheduled_for ?? j.published_at ?? j.created_at).slice(0, 10);
        if (refDate !== dateFilter) return false;
      }
      return true;
    });
  }, [jobs, marketplaceFilter, channelFilter, statusFilter, productSearch, dateFilter]);

  async function handlePublishNow(jobId: string) {
    setPublishingId(jobId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/publications/${jobId}/publish`, { method: "POST" });
      const data = (await res.json()) as { ok: boolean; message: string };
      setFeedback({ ok: data.ok, message: data.message });
      router.refresh();
    } catch {
      setFeedback({ ok: false, message: "Erro ao acionar a publicação." });
    } finally {
      setPublishingId(null);
    }
  }

  async function handleRunScheduler() {
    setRunningWorker(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/scheduler/process", { method: "POST" });
      const data = (await res.json()) as {
        ok: boolean;
        processed?: number;
        succeeded?: number;
        failed?: number;
        error?: string;
      };
      setFeedback({
        ok: data.ok,
        message: data.ok
          ? `Fila processada: ${data.processed ?? 0} item(ns) (${data.succeeded ?? 0} concluídos, ${data.failed ?? 0} com erro).`
          : data.error ?? "Erro ao processar fila de agendamentos.",
      });
      router.refresh();
    } finally {
      setRunningWorker(false);
    }
  }

  function handleSchedule(jobId: string) {
    const value = scheduleInputs[jobId];
    if (!value) {
      setFeedback({ ok: false, message: "Escolha data e horário (America/Sao_Paulo)." });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const res = await schedulePublicationJobAction(jobId, value);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  function handleCancel(jobId: string) {
    if (!window.confirm("Cancelar esta publicação antes do envio?")) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await cancelScheduledPublicationAction(jobId);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  function handleRetry(jobId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await retryFailedPublicationAction(jobId);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  const kpis = [
    { label: "Pendentes", value: stats.pending, icon: Clock, tone: "text-amber-700 bg-amber-50" },
    { label: "Aprovadas", value: stats.approved, icon: CheckCircle2, tone: "text-sky-700 bg-sky-50" },
    { label: "Agendadas", value: stats.scheduled, icon: CalendarClock, tone: "text-indigo-700 bg-indigo-50" },
    { label: "Em processamento", value: stats.processing, icon: Loader2, tone: "text-slate-700 bg-slate-100" },
    { label: "Concluídas", value: stats.completed, icon: Send, tone: "text-emerald-700 bg-emerald-50" },
    { label: "Com erro", value: stats.errored, icon: AlertCircle, tone: "text-red-700 bg-red-50" },
  ];

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {/* Indicadores de sucesso e falhas */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card key={kpi.label}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-500">{kpi.label}</span>
                  <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${kpi.tone}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                </div>
                <p className="mt-2 text-2xl font-bold text-slate-900">{kpi.value}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Filtros obrigatórios: Marketplace, Canal, Produto, Data, Status */}
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select
              value={marketplaceFilter}
              onChange={(e) => setMarketplaceFilter(e.target.value)}
              aria-label="Filtrar por marketplace"
            >
              <option value="all">Todos marketplaces</option>
              {marketplaces.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>

            <Select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              aria-label="Filtrar por canal"
            >
              <option value="all">Todos canais</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>

            <Input
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder="Filtrar por produto..."
            />

            <Input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filtrar por data"
            />

            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar por status"
            >
              <option value="all">Todos status</option>
              <option value="pending_approval">Pendentes</option>
              <option value="approved">Aprovadas</option>
              <option value="scheduled">Agendadas</option>
              <option value="publishing">Em processamento</option>
              <option value="published">Concluídas</option>
              <option value="failed">Com erro</option>
              <option value="cancelled">Canceladas</option>
            </Select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
            <span>
              Fuso horário do motor: <strong>America/Sao_Paulo</strong>
              {stats.successRate !== null ? ` · Taxa de sucesso real: ${stats.successRate}%` : ""}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={runningWorker}
              onClick={handleRunScheduler}
            >
              <Play className="h-3.5 w-3.5" />
              {runningWorker ? "Processando fila..." : "Processar fila vencida agora"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Lista de publicações */}
      {filteredJobs.length === 0 ? (
        <EmptyState
          icon={<Send className="h-6 w-6" />}
          title="Nenhuma publicação encontrada"
          description="Aprove ofertas na Central de Aprovação para publicar no Instagram Business, agendar ou compartilhar no WhatsApp Business."
        />
      ) : (
        <div className="space-y-4">
          {filteredJobs.map((job) => {
            const badge = STATUS_BADGE[job.status];
            const isApproved = Boolean(job.approved_by) && job.status === "approved";

            return (
              <Card key={job.id}>
                <CardContent className="space-y-3 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {job.product_title}
                        </h3>
                        <Badge tone="brand">{job.channel_name}</Badge>
                        <Badge tone="neutral">{job.marketplace_name}</Badge>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        Criada: {formatSaoPauloDateTime(job.created_at)}
                        {job.approved_at
                          ? ` · Aprovada: ${formatSaoPauloDateTime(job.approved_at)}`
                          : ""}
                        {job.scheduled_for
                          ? ` · Agendada: ${formatSaoPauloDateTime(job.scheduled_for)}`
                          : ""}
                        {job.published_at
                          ? ` · Concluída: ${formatSaoPauloDateTime(job.published_at)}`
                          : ""}
                      </p>
                    </div>

                    {job.external_post_id ? (
                      <code className="rounded bg-emerald-50 px-2 py-1 font-mono text-[11px] text-emerald-800">
                        ID: {job.external_post_id}
                      </code>
                    ) : null}
                  </div>

                  <p className="line-clamp-3 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
                    {job.caption}
                  </p>

                  {job.error_message ? (
                    <Alert tone="danger">
                      {job.error_message}
                      {job.attempt_count > 0
                        ? ` (Tentativas: ${job.attempt_count}/${job.max_attempts})`
                        : ""}
                    </Alert>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                    {isApproved && job.channel_platform === "instagram" ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={publishingId === job.id}
                        onClick={() => handlePublishNow(job.id)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        {publishingId === job.id ? "Publicando..." : "Publicar agora"}
                      </Button>
                    ) : null}

                    {isApproved && job.channel_platform === "whatsapp" ? (
                      <Link
                        href={`/canais/whatsapp?job=${job.id}`}
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-700 px-3 text-xs font-medium text-white hover:bg-emerald-800"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Compartilhar no WhatsApp
                      </Link>
                    ) : null}

                    {isApproved ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="datetime-local"
                          value={scheduleInputs[job.id] ?? ""}
                          onChange={(e) =>
                            setScheduleInputs((prev) => ({
                              ...prev,
                              [job.id]: e.target.value,
                            }))
                          }
                          className="h-8 w-44 text-xs"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isPending}
                          onClick={() => handleSchedule(job.id)}
                        >
                          <CalendarClock className="h-3.5 w-3.5" />
                          Agendar
                        </Button>
                      </div>
                    ) : null}

                    {job.status === "failed" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isPending}
                        onClick={() => handleRetry(job.id)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Reprocessar manualmente
                      </Button>
                    ) : null}

                    {["approved", "scheduled", "failed"].includes(job.status) ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isPending}
                        onClick={() => handleCancel(job.id)}
                      >
                        <XCircle className="h-3.5 w-3.5 text-red-600" />
                        Cancelar
                      </Button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Histórico e Logs detalhados */}
      <Card>
        <CardHeader>
          <CardTitle>Histórico e logs de execução</CardTitle>
          <CardDescription>
            Auditoria detalhada de aprovações, envios, erros e confirmações (sem tokens/segredos)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <EmptyState
              compact
              icon={<FileClock className="h-5 w-5" />}
              title="Sem logs registrados"
              description="Cada etapa de aprovação, agendamento, publicação ou erro é gravada automaticamente aqui."
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {logs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-800">{log.message}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                      {log.event_type} · {formatSaoPauloDateTime(log.created_at)}
                    </p>
                  </div>
                  <Badge
                    tone={
                      log.level === "error"
                        ? "danger"
                        : log.level === "warning"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {log.level}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
