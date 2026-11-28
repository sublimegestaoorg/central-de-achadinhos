"use client";

import { useMemo, useState, useTransition } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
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
} from "@/components/ui/primitives";
import {
  cancelScheduledPublicationAction,
  schedulePublicationJobAction,
} from "@/app/(app)/actions";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import type { PublicationJobStatus } from "@/types/database";

export interface CalendarJobItem {
  id: string;
  status: PublicationJobStatus;
  caption: string;
  scheduled_for: string | null;
  product_title: string;
  channel_name: string;
}

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

export function CalendarView({ jobs }: { jobs: CalendarJobItem[] }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [scheduleInputs, setScheduleInputs] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const monthLabel = useMemo(() => {
    return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
      new Date(year, month, 1)
    );
  }, [year, month]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ day: number | null; items: CalendarJobItem[] }> = [];

    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ day: null, items: [] });
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const items = jobs.filter((job) => {
        if (!job.scheduled_for) return false;
        const d = new Date(job.scheduled_for);
        return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
      });
      cells.push({ day, items });
    }

    return cells;
  }, [jobs, year, month]);

  const scheduledJobs = useMemo(
    () =>
      jobs
        .filter((j) => Boolean(j.scheduled_for))
        .sort(
          (a, b) =>
            new Date(a.scheduled_for!).getTime() - new Date(b.scheduled_for!).getTime()
        ),
    [jobs]
  );

  const unscheduledApproved = useMemo(
    () => jobs.filter((j) => j.status === "approved" && !j.scheduled_for),
    [jobs]
  );

  function prevMonth() {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  }

  function handleSchedule(jobId: string) {
    const value = scheduleInputs[jobId];
    if (!value) {
      setFeedback({ ok: false, message: "Escolha data e hora antes de agendar." });
      return;
    }
    setFeedback(null);
    startTransition(async () => {
      const res = await schedulePublicationJobAction(jobId, value);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  function handleCancel(jobId: string) {
    if (!window.confirm("Cancelar este agendamento antes da publicação?")) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await cancelScheduledPublicationAction(jobId);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {/* Grade mensal */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <CardTitle className="capitalize">{monthLabel}</CardTitle>
            <CardDescription>
              Visualização mensal de publicações agendadas por canal
            </CardDescription>
          </div>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={prevMonth} aria-label="Mês anterior">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={nextMonth} aria-label="Próximo mês">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-slate-500">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-2">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, index) => (
              <div
                key={index}
                className={`min-h-[82px] rounded-lg border p-1.5 sm:min-h-[96px] sm:p-2 ${
                  cell.day === null
                    ? "border-transparent bg-slate-50/40"
                    : "border-slate-100 bg-white"
                }`}
              >
                {cell.day !== null ? (
                  <>
                    <span className="text-xs font-medium text-slate-600">{cell.day}</span>
                    <div className="mt-1 space-y-1">
                      {cell.items.slice(0, 2).map((item) => (
                        <div
                          key={item.id}
                          className="truncate rounded bg-brand-secondary px-1.5 py-0.5 text-[10px] font-medium text-brand-secondary-foreground"
                          title={`${item.product_title} (${item.channel_name})`}
                        >
                          {item.product_title}
                        </div>
                      ))}
                      {cell.items.length > 2 ? (
                        <p className="text-[10px] text-slate-400">
                          +{cell.items.length - 2} mais
                        </p>
                      ) : null}
                    </div>
                  </>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Lista cronológica */}
        <Card>
          <CardHeader>
            <CardTitle>Publicações agendadas</CardTitle>
            <CardDescription>Itens reais com data e hora definidos</CardDescription>
          </CardHeader>
          <CardContent>
            {scheduledJobs.length === 0 ? (
              <EmptyState
                compact
                icon={<CalendarDays className="h-5 w-5" />}
                title="Nenhuma publicação agendada"
                description="Aprove uma oferta na Central de Aprovação e defina data e horário para vê-la no calendário."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {scheduledJobs.map((job) => (
                  <li key={job.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-900">
                        {job.product_title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {job.channel_name} · {formatSaoPauloDateTime(job.scheduled_for)} (America/Sao_Paulo)
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={job.status === "published" ? "success" : "info"}>
                        {job.status}
                      </Badge>
                      {job.status === "scheduled" ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={isPending}
                          onClick={() => handleCancel(job.id)}
                        >
                          Cancelar
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Aprovadas aguardando data */}
        <Card>
          <CardHeader>
            <CardTitle>Aprovadas prontas para agendar</CardTitle>
            <CardDescription>
              Defina data e horário para incluir no calendário editorial
            </CardDescription>
          </CardHeader>
          <CardContent>
            {unscheduledApproved.length === 0 ? (
              <EmptyState
                compact
                icon={<Clock className="h-5 w-5" />}
                title="Sem ofertas aprovadas aguardando agendamento"
                description="As ofertas aprovadas sem data aparecerão aqui para agendamento rápido."
              />
            ) : (
              <div className="space-y-3">
                {unscheduledApproved.map((job) => (
                  <div
                    key={job.id}
                    className="space-y-2 rounded-lg border border-slate-100 bg-slate-50/70 p-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">{job.product_title}</p>
                      <p className="text-xs text-slate-500">{job.channel_name}</p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        type="datetime-local"
                        value={scheduleInputs[job.id] ?? ""}
                        onChange={(e) =>
                          setScheduleInputs((prev) => ({
                            ...prev,
                            [job.id]: e.target.value,
                          }))
                        }
                        className="h-9 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={isPending}
                        onClick={() => handleSchedule(job.id)}
                      >
                        Agendar
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
