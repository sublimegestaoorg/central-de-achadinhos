"use client";

import { useState, useTransition } from "react";
import { Clock, Pause, Play, Plus, Trash2, Zap } from "lucide-react";
import {
  createWorkflowAction,
  deleteWorkflowAction,
  runScheduleManuallyAction,
  toggleScheduleAction,
  toggleWorkflowAction,
  triggerWorkflowTestAction,
  updateScheduleTimeAction,
} from "@/app/(app)/central-inteligencia/actions";
import type {
  AutomationExecutionRow,
  AutomationScheduleRow,
  AutomationWorkflowRow,
  WorkflowEventType,
} from "@/types/agents";

const EVENT_LABELS: Record<WorkflowEventType, string> = {
  price_drop: "Produto monitorado caiu de preço",
  high_score_offer: "Oferta atingiu pontuação >= 90",
  publication_error: "Publicação apresentou erro",
  top_product_performance: "Produto teve bom desempenho",
  coupon_expired: "Cupom expirou",
  integration_disconnected: "Integração desconectada",
};

interface Props {
  schedules: AutomationScheduleRow[];
  workflows: AutomationWorkflowRow[];
  executions: AutomationExecutionRow[];
  globalPause: boolean;
}

export function AutomationWorkflowsPanel({
  schedules,
  workflows,
  executions,
  globalPause,
}: Props) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      {feedback ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-800">
          {feedback}
        </div>
      ) : null}

      {/* Rotinas agendadas America/Sao_Paulo */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Clock className="h-4 w-4 text-slate-700" />
              Rotinas Automáticas (America/Sao_Paulo)
            </h3>
            <p className="text-xs text-slate-500">
              Execução orientada a agenda sem polling contínuo. Ative, pause, ajuste horários ou execute manualmente.
            </p>
          </div>
          {globalPause ? (
            <span className="rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-700">
              Pausa global ativa
            </span>
          ) : null}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {schedules.map((sched) => (
            <div
              key={sched.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/60 p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">{sched.name}</p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      sched.is_active
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {sched.is_active ? "Ativa" : "Pausada"}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">{sched.description}</p>
                <form
                  action={(fd) => {
                    startTransition(async () => {
                      const res = await updateScheduleTimeAction(fd);
                      setFeedback(
                        res.ok
                          ? `Horário da rotina "${sched.name}" atualizado.`
                          : res.error ?? "Erro ao atualizar rotina."
                      );
                    });
                  }}
                  className="mt-3 flex flex-wrap items-center gap-2"
                >
                  <input type="hidden" name="schedule_id" value={sched.id} />
                  <input
                    type="time"
                    name="time_of_day"
                    defaultValue={sched.time_of_day}
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                  />
                  {sched.routine_slot === "daytime" ? (
                    <input
                      type="number"
                      name="interval_minutes"
                      min={30}
                      max={1440}
                      defaultValue={sched.interval_minutes ?? 240}
                      placeholder="min"
                      className="w-20 rounded border border-slate-200 bg-white px-2 py-1 text-xs"
                    />
                  ) : null}
                  <button
                    type="submit"
                    disabled={isPending}
                    className="rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Salvar
                  </button>
                </form>
                <p className="mt-2 text-[11px] text-slate-500">
                  Última execução:{" "}
                  {sched.last_run_at
                    ? new Date(sched.last_run_at).toLocaleString("pt-BR")
                    : "Ainda não executada"}
                </p>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() =>
                    startTransition(async () => {
                      await toggleScheduleAction(sched.id, !sched.is_active);
                      setFeedback(
                        `Rotina "${sched.name}" ${!sched.is_active ? "ativada" : "pausada"}.`
                      );
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  {sched.is_active ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {sched.is_active ? "Pausar" : "Ativar"}
                </button>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={() =>
                    startTransition(async () => {
                      const res = await runScheduleManuallyAction(sched.id);
                      setFeedback(
                        res.results?.[0]?.summary ?? `Rotina "${sched.name}" executada manualmente.`
                      );
                    })
                  }
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Executar agora
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Workflows orientados a eventos */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-1 flex items-center gap-2 text-base font-semibold text-slate-900">
          <Zap className="h-4 w-4 text-slate-700" />
          Motor de Workflows por Eventos
        </h3>
        <p className="mb-4 text-xs text-slate-500">
          Conecta eventos internos a ações seguras com deduplicação e aprovação humana obrigatória.
        </p>

        <div className="space-y-3">
          {workflows.map((wf) => {
            const firstTrigger = wf.triggers?.[0];
            return (
              <div
                key={wf.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900">{wf.name}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        wf.is_active
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {wf.is_active ? "Ativo" : "Pausado"}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">
                      Autonomia mín.: Nível {wf.min_autonomy_level}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">{wf.description}</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Evento:{" "}
                    {firstTrigger
                      ? EVENT_LABELS[firstTrigger.event_type] ?? firstTrigger.event_type
                      : "Não definido"}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {firstTrigger ? (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        startTransition(async () => {
                          const res = await triggerWorkflowTestAction(firstTrigger.event_type);
                          setFeedback(
                            res.executions[0]?.summary ??
                              `Evento "${firstTrigger.event_type}" avaliado (${res.triggered} disparado(s)).`
                          );
                        })
                      }
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Disparar verificação
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      startTransition(async () => {
                        await toggleWorkflowAction(wf.id, !wf.is_active);
                        setFeedback(`Workflow "${wf.name}" ${!wf.is_active ? "ativado" : "pausado"}.`);
                      })
                    }
                    className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {wf.is_active ? "Pausar" : "Ativar"}
                  </button>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() =>
                      startTransition(async () => {
                        await deleteWorkflowAction(wf.id);
                        setFeedback(`Workflow "${wf.name}" removido.`);
                      })
                    }
                    aria-label="Excluir workflow"
                    className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Criar novo workflow */}
        <form
          action={(fd) => {
            startTransition(async () => {
              const res = await createWorkflowAction(fd);
              setFeedback(res.ok ? "Novo workflow criado com sucesso." : res.error ?? "Erro ao criar workflow.");
            });
          }}
          className="mt-5 grid gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-4 sm:grid-cols-2 lg:grid-cols-5"
        >
          <input
            type="text"
            name="name"
            required
            placeholder="Nome do novo workflow"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
          />
          <select
            name="event_type"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            {Object.entries(EVENT_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
          <select
            name="agent_slug"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="radar_agent">Agente Radar</option>
            <option value="marketing_agent">Agente de Marketing</option>
            <option value="analyst_agent">Agente Analista</option>
            <option value="operations_agent">Agente de Operações</option>
          </select>
          <select
            name="action_type"
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="create_recommendation">Gerar recomendação</option>
            <option value="prepare_product_draft">Preparar rascunho de achadinho</option>
            <option value="prepare_campaign_draft">Preparar rascunho de campanha</option>
            <option value="suggest_reprocess">Sugerir reprocessamento</option>
            <option value="flag_content_review">Alertar revisão de conteúdo</option>
          </select>
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Criar workflow
          </button>
        </form>
      </section>

      {/* Histórico recente de execuções */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">
          Execuções recentes de rotinas e workflows
        </h3>
        {executions.length === 0 ? (
          <p className="text-xs text-slate-500">Nenhuma execução registrada ainda.</p>
        ) : (
          <div className="space-y-2">
            {executions.slice(0, 12).map((exec) => (
              <div
                key={exec.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-slate-800">[{exec.execution_kind}]</span>{" "}
                  <span className="text-slate-700">{exec.summary}</span>
                </div>
                <span className="rounded bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600">
                  {exec.status} • {new Date(exec.started_at).toLocaleString("pt-BR")}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
