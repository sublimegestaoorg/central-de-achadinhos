import type { Metadata } from "next";
import Link from "next/link";
import { FileClock, PlusCircle, Send } from "lucide-react";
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
import { requireAuthenticatedWorkspace } from "@/lib/supabase/workspace";
import { formatDateTimeBR } from "@/lib/utils";
import type { PublicationJobStatus } from "@/types/database";

export const metadata: Metadata = {
  title: "Publicações",
};

interface PublicationRow {
  id: string;
  status: PublicationJobStatus;
  caption: string;
  scheduled_for: string | null;
  published_at: string | null;
  error_message: string | null;
  created_at: string;
  products: { title: string } | null;
  social_channels: { name: string; platform: string } | null;
}

interface LogRow {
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
  pending_approval: { label: "Aguardando aprovação", tone: "warning" },
  approved: { label: "Aprovada", tone: "info" },
  scheduled: { label: "Agendada", tone: "info" },
  publishing: { label: "Publicando", tone: "info" },
  published: { label: "Publicada", tone: "success" },
  failed: { label: "Com erro", tone: "danger" },
  rejected: { label: "Rejeitada", tone: "danger" },
  cancelled: { label: "Cancelada", tone: "neutral" },
};

export default async function PublicationsPage() {
  const { supabase, userId } = await requireAuthenticatedWorkspace();

  const [jobsRes, logsRes] = await Promise.all([
    supabase
      .from("publication_jobs")
      .select(
        "id, status, caption, scheduled_for, published_at, error_message, created_at, products(title), social_channels(name, platform)"
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("publication_logs")
      .select("id, level, event_type, message, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20),
  ]);

  const jobs = (jobsRes.data ?? []) as unknown as PublicationRow[];
  const logs = (logsRes.data ?? []) as unknown as LogRow[];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Publicações"
        description="Histórico completo de jobs de publicação e logs reais de auditoria por canal."
        actions={
          <Link
            href="/estudio"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground shadow-sm transition hover:opacity-90"
          >
            <PlusCircle className="h-4 w-4" />
            Criar no Estúdio
          </Link>
        }
      />

      <Alert tone="info" title="Sem publicação automática na Fase 1">
        A publicação automática via Meta Graph API (Instagram) e WhatsApp Cloud API será ativada
        somente após a validação da Fase 1. Todos os registros abaixo refletem exclusivamente o
        histórico real no PostgreSQL.
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>Fila e histórico de publicações ({jobs.length})</CardTitle>
          <CardDescription>
            Status real de rascunhos, aprovações, agendamentos, envios e falhas
          </CardDescription>
        </CardHeader>
        <CardContent>
          {jobs.length === 0 ? (
            <EmptyState
              icon={<Send className="h-6 w-6" />}
              title="Nenhuma publicação registrada"
              description="Crie uma publicação no Estúdio de criação ou ao cadastrar um novo achadinho."
              action={
                <Link
                  href="/aprovacao"
                  className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  Ir para Aprovações
                </Link>
              }
            />
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => {
                const badge = STATUS_BADGE[job.status];
                return (
                  <div
                    key={job.id}
                    className="rounded-xl border border-slate-200/80 bg-white p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {job.products?.title ?? "Produto"}
                        </p>
                        <Badge tone="brand">{job.social_channels?.name ?? "Canal"}</Badge>
                        <Badge tone={badge.tone}>{badge.label}</Badge>
                      </div>
                      <span className="text-xs text-slate-400">
                        Criada em {formatDateTimeBR(job.created_at)}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-xs text-slate-600">
                      {job.caption}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-4 text-[11px] text-slate-500">
                      {job.scheduled_for ? (
                        <span>Agendada: {formatDateTimeBR(job.scheduled_for)}</span>
                      ) : null}
                      {job.published_at ? (
                        <span>Publicada: {formatDateTimeBR(job.published_at)}</span>
                      ) : null}
                    </div>
                    {job.error_message ? (
                      <Alert tone="danger" className="mt-3">
                        {job.error_message}
                      </Alert>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logs de execução e auditoria</CardTitle>
          <CardDescription>Registros imutáveis gravados na tabela publication_logs</CardDescription>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <EmptyState
              compact
              icon={<FileClock className="h-5 w-5" />}
              title="Sem logs registrados"
              description="Eventos de criação, aprovação, agendamento e erros aparecem automaticamente aqui."
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {logs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-slate-800">{log.message}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {log.event_type} · {formatDateTimeBR(log.created_at)}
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
