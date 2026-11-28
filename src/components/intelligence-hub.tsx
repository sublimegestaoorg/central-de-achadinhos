"use client";

import { useState, useTransition } from "react";
import {
  Activity,
  AlertTriangle,
  Bot,
  Brain,
  CheckCircle2,
  Coins,
  Megaphone,
  PauseCircle,
  PlayCircle,
  ShieldAlert,
  Trash2,
  Workflow,
  XCircle,
} from "lucide-react";
import { AgentChatPanel } from "@/components/agent-chat-panel";
import { AutomationWorkflowsPanel } from "@/components/automation-workflows-panel";
import { SmartCampaignsPanel } from "@/components/smart-campaigns-panel";
import { AUTONOMY_LEVEL_INFO } from "@/lib/agents/security";
import {
  decideAiApprovalAction,
  deleteAgentMemoryAction,
  toggleGlobalAutomationPauseAction,
  updateBudgetAndAutonomyAction,
  upsertAgentMemoryAction,
} from "@/app/(app)/central-inteligencia/actions";
import type {
  AiAgentLogRow,
  AiAgentMemoryRow,
  AiAgentRow,
  AiAgentRunRow,
  AiAgentTaskRow,
  AiApprovalRow,
  AiBudgetRow,
  AiConversationRow,
  AiMessageRow,
  AiUsageEventRow,
  AutonomyLevel,
  AutomationExecutionRow,
  AutomationScheduleRow,
  AutomationWorkflowRow,
  SmartCampaignRow,
} from "@/types/agents";

type HubTab =
  | "chat"
  | "agents"
  | "campaigns"
  | "automations"
  | "approvals"
  | "memory_costs";

interface RecommendationItem {
  id: string;
  agent_slug: string | null;
  title: string;
  description: string;
  suggested_action: string;
  priority: string;
  confidence_label?: string | null;
  status: string;
  created_at: string;
}

interface Props {
  agents: AiAgentRow[];
  budget: AiBudgetRow;
  dailySpentUsd: number;
  monthlySpentUsd: number;
  tasks: AiAgentTaskRow[];
  runs: AiAgentRunRow[];
  logs: AiAgentLogRow[];
  memory: AiAgentMemoryRow[];
  workflows: AutomationWorkflowRow[];
  schedules: AutomationScheduleRow[];
  executions: AutomationExecutionRow[];
  approvals: AiApprovalRow[];
  usageEvents: AiUsageEventRow[];
  campaigns: SmartCampaignRow[];
  conversations: AiConversationRow[];
  messages: AiMessageRow[];
  recommendations: RecommendationItem[];
  geminiConfigured: boolean;
}

export function IntelligenceHub({
  agents,
  budget,
  dailySpentUsd,
  monthlySpentUsd,
  tasks,
  runs,
  logs,
  memory,
  workflows,
  schedules,
  executions,
  approvals,
  usageEvents,
  campaigns,
  conversations,
  messages,
  recommendations,
  geminiConfigured,
}: Props) {
  const [activeTab, setActiveTab] = useState<HubTab>("chat");
  const [isPending, startTransition] = useTransition();
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  const pendingApprovals = approvals.filter((a) => a.status === "pending");
  const runningTasks = tasks.filter(
    (t) => t.status === "pending" || t.status === "running" || t.status === "awaiting_approval"
  );
  const completedTasks = tasks.filter((t) => t.status === "completed");
  const securityAlerts = logs.filter((l) => l.severity === "security" || l.severity === "error");

  const autonomyMeta =
    AUTONOMY_LEVEL_INFO[(budget.autonomy_level as AutonomyLevel) || 1] ?? AUTONOMY_LEVEL_INFO[1];

  const costByAgent = new Map<string, { calls: number; tokens: number; costUsd: number }>();
  for (const ev of usageEvents) {
    const cur = costByAgent.get(ev.agent_slug) ?? { calls: 0, tokens: 0, costUsd: 0 };
    cur.calls += 1;
    cur.tokens += Number(ev.input_tokens ?? 0) + Number(ev.output_tokens ?? 0);
    cur.costUsd += Number(ev.estimated_cost_usd ?? 0);
    costByAgent.set(ev.agent_slug, cur);
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho + Botão Global PAUSAR TODAS AS AUTOMAÇÕES */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Central de Inteligência</h1>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {autonomyMeta.name}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            5 agentes especializados trabalhando sobre dados reais, com aprovação humana obrigatória para ações externas.
          </p>
        </div>

        <button
          type="button"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              const nextState = !budget.global_pause;
              const res = await toggleGlobalAutomationPauseAction(nextState);
              if (res.ok) {
                setBannerMsg(
                  nextState
                    ? "PAUSA GLOBAL ATIVADA: todas as rotinas e workflows autônomos foram interrompidos."
                    : "Automações retomadas conforme o nível de autonomia configurado."
                );
              }
            })
          }
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold shadow-sm transition ${
            budget.global_pause
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : "bg-red-600 text-white hover:bg-red-700"
          }`}
        >
          {budget.global_pause ? (
            <>
              <PlayCircle className="h-4 w-4" />
              RETOMAR AUTOMAÇÕES
            </>
          ) : (
            <>
              <PauseCircle className="h-4 w-4" />
              PAUSAR TODAS AS AUTOMAÇÕES
            </>
          )}
        </button>
      </div>

      {budget.global_pause ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          Todas as automações agendadas e workflows por eventos estão pausados globalmente. O chat continua disponível sob demanda.
        </div>
      ) : null}

      {bannerMsg ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-800">
          {bannerMsg}
        </div>
      ) : null}

      {/* Cards de resumo */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Agentes ativos</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            {agents.filter((a) => a.is_active).length}/{agents.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Tarefas em andamento</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{runningTasks.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Tarefas concluídas</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">{completedTasks.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Aprovações pendentes</p>
          <p className="mt-1 text-2xl font-bold text-amber-600">{pendingApprovals.length}</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Consumo IA (mês)</p>
          <p className="mt-1 text-2xl font-bold text-slate-900">
            US$ {monthlySpentUsd.toFixed(4)}
          </p>
          <p className="text-[11px] text-slate-500">
            Limite: US$ {Number(budget.monthly_limit_usd).toFixed(2)}/mês
          </p>
        </div>
      </div>

      {/* Navegação por abas */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {(
          [
            { id: "chat", label: "Assistente Central", icon: Bot },
            { id: "agents", label: "Agentes & Atividades", icon: Activity },
            { id: "campaigns", label: "Campanhas Inteligentes", icon: Megaphone },
            { id: "automations", label: "Rotinas & Workflows", icon: Workflow },
            {
              id: "approvals",
              label: `Aprovações & Alertas (${pendingApprovals.length})`,
              icon: AlertTriangle,
            },
            { id: "memory_costs", label: "Memória, Autonomia & Custos IA", icon: Coins },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition ${
                active
                  ? "bg-slate-900 text-white"
                  : "bg-white text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Chat */}
      {activeTab === "chat" ? (
        <AgentChatPanel
          conversations={conversations}
          initialMessages={messages}
          geminiConfigured={geminiConfigured}
        />
      ) : null}

      {/* TAB 2: Agentes, tarefas e histórico */}
      {activeTab === "agents" ? (
        <div className="space-y-6">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {agents.map((ag) => (
              <div key={ag.id} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{ag.name}</p>
                    <p className="text-xs text-slate-500">{ag.role_title}</p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {ag.default_model}
                  </span>
                </div>
                <p className="mt-2 text-xs text-slate-600">{ag.description}</p>
                <div className="mt-3">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">
                    Ferramentas autorizadas
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(ag.allowed_tools ?? []).map((tool) => (
                      <span
                        key={tool}
                        className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                      >
                        {tool}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">Tarefas dos Agentes</h3>
              {tasks.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma tarefa registrada ainda.</p>
              ) : (
                <div className="space-y-2">
                  {tasks.slice(0, 15).map((task) => (
                    <div
                      key={task.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">{task.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {task.agent_slug} • {new Date(task.created_at).toLocaleString("pt-BR")}
                        </p>
                      </div>
                      <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        {task.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                Auditoria de Decisões e Execuções ({runs.length})
              </h3>
              {logs.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhum log de auditoria registrado ainda.</p>
              ) : (
                <div className="space-y-2">
                  {logs.slice(0, 15).map((lg) => (
                    <div
                      key={lg.id}
                      className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{lg.agent_slug}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            lg.severity === "security" || lg.severity === "error"
                              ? "bg-red-100 text-red-700"
                              : "bg-white text-slate-600"
                          }`}
                        >
                          {lg.severity}
                        </span>
                      </div>
                      <p className="mt-0.5">{lg.decision}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: Campanhas Inteligentes */}
      {activeTab === "campaigns" ? <SmartCampaignsPanel campaigns={campaigns} /> : null}

      {/* TAB 4: Rotinas & Workflows */}
      {activeTab === "automations" ? (
        <AutomationWorkflowsPanel
          schedules={schedules}
          workflows={workflows}
          executions={executions}
          globalPause={budget.global_pause}
        />
      ) : null}

      {/* TAB 5: Aprovações, Recomendações e Alertas */}
      {activeTab === "approvals" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">
              Aprovações Pendentes ({pendingApprovals.length})
            </h3>
            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-slate-500">
                Nenhuma aprovação pendente no momento. Toda ação externa ou campanha em lote aparecerá aqui.
              </p>
            ) : (
              <div className="space-y-3">
                {pendingApprovals.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                      <span className="rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                        {item.action_type}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-700">{item.summary}</p>
                    <div className="mt-3 flex gap-2">
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          startTransition(async () => {
                            await decideAiApprovalAction({
                              approvalId: item.id,
                              decision: "approved",
                            });
                            setBannerMsg(`Aprovação "${item.title}" autorizada.`);
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Aprovar
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() =>
                          startTransition(async () => {
                            await decideAiApprovalAction({
                              approvalId: item.id,
                              decision: "rejected",
                            });
                            setBannerMsg(`Aprovação "${item.title}" recusada.`);
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Recusar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h3 className="mb-3 text-sm font-semibold text-slate-900">
                Recomendações dos Agentes
              </h3>
              {recommendations.length === 0 ? (
                <p className="text-xs text-slate-500">Nenhuma recomendação pendente.</p>
              ) : (
                <div className="space-y-2.5">
                  {recommendations.slice(0, 8).map((rec) => (
                    <div key={rec.id} className="rounded-lg border border-slate-200 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-900">{rec.title}</p>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-700">
                          {rec.priority}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-600">{rec.description}</p>
                      <p className="mt-1 font-medium text-slate-800">
                        Próximo passo: {rec.suggested_action}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {securityAlerts.length > 0 ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                <h3 className="mb-2 text-xs font-bold uppercase text-red-800">
                  Alertas de Segurança e Operações ({securityAlerts.length})
                </h3>
                {securityAlerts.slice(0, 5).map((al) => (
                  <p key={al.id} className="text-xs text-red-900">
                    • [{al.agent_slug}] {al.decision}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* TAB 6: Memória, Autonomia e Custos de IA */}
      {activeTab === "memory_costs" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Autonomia e Limites de Orçamento */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="mb-1 flex items-center gap-2 text-base font-semibold text-slate-900">
              <Coins className="h-4 w-4 text-slate-700" />
              Autonomia e Controle de Custos de IA
            </h3>
            <p className="mb-4 text-xs text-slate-500">
              Mesmo no Nível 3, publicações externas, envio de mensagens, credenciais, gastos extras e exclusões exigem aprovação humana.
            </p>

            <form
              action={(fd) => {
                startTransition(async () => {
                  const res = await updateBudgetAndAutonomyAction(fd);
                  setBannerMsg(
                    res.ok
                      ? "Configurações de autonomia e orçamento de IA atualizadas."
                      : res.error ?? "Erro ao salvar configurações."
                  );
                });
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nível de autonomia
                </label>
                <select
                  name="autonomy_level"
                  defaultValue={String(budget.autonomy_level)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                >
                  <option value="1">Nível 1 — Assistido (apenas analisa e recomenda)</option>
                  <option value="2">
                    Nível 2 — Semiautomático (executa tarefas internas e gera rascunhos)
                  </option>
                  <option value="3">
                    Nível 3 — Automação Controlada (rotinas internas com limites; externo bloqueado)
                  </option>
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Limite diário (US$)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    min={0}
                    name="daily_limit_usd"
                    defaultValue={Number(budget.daily_limit_usd)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Gasto hoje: US$ {dailySpentUsd.toFixed(4)}
                  </p>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Limite mensal (US$)
                  </label>
                  <input
                    type="number"
                    step="0.50"
                    min={0}
                    name="monthly_limit_usd"
                    defaultValue={Number(budget.monthly_limit_usd)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    Gasto no mês: US$ {monthlySpentUsd.toFixed(4)}
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Modelo econômico (tarefas simples)
                  </label>
                  <input
                    type="text"
                    name="simple_task_model"
                    defaultValue={budget.simple_task_model}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Modelo avançado (análises complexas)
                  </label>
                  <input
                    type="text"
                    name="complex_task_model"
                    defaultValue={budget.complex_task_model}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  name="pause_non_essential_on_limit"
                  defaultChecked={budget.pause_non_essential_on_limit}
                />
                Pausar tarefas de IA não essenciais ao atingir o limite
              </label>

              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  name="allow_safe_auto_fixes"
                  defaultChecked={budget.allow_safe_auto_fixes}
                />
                Permitir correções internas estritamente seguras (ex.: desativar cupons vencidos)
              </label>

              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Salvar política de autonomia e custos
              </button>
            </form>

            {/* Consumo por agente */}
            <div className="mt-5 border-t border-slate-100 pt-4">
              <h4 className="mb-2 text-xs font-semibold uppercase text-slate-500">
                Consumo por Agente
              </h4>
              {costByAgent.size === 0 ? (
                <p className="text-xs text-slate-500">
                  Nenhuma chamada paga registrada ainda (US$ 0,0000).
                </p>
              ) : (
                <div className="space-y-1.5">
                  {Array.from(costByAgent.entries()).map(([slug, stat]) => (
                    <div
                      key={slug}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs"
                    >
                      <span className="font-medium text-slate-800">{slug}</span>
                      <span className="text-slate-600">
                        {stat.calls} req • {stat.tokens} tokens • US$ {stat.costUsd.toFixed(5)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Memória Operacional */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="mb-1 flex items-center gap-2 text-base font-semibold text-slate-900">
              <Brain className="h-4 w-4 text-slate-700" />
              Memória Operacional dos Agentes
            </h3>
            <p className="mb-4 text-xs text-slate-500">
              Preferências de campanhas, categorias prioritárias e regras de divulgação consultadas pelos agentes.
              Agentes nunca podem transformar hipóteses em fatos confirmados.
            </p>

            <form
              action={(fd) => {
                startTransition(async () => {
                  const res = await upsertAgentMemoryAction(fd);
                  setBannerMsg(
                    res.ok ? "Preferência salva na memória operacional." : res.error ?? "Erro ao salvar."
                  );
                });
              }}
              className="mb-4 space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5"
            >
              <div className="grid gap-2 sm:grid-cols-2">
                <select
                  name="memory_category"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="priority_category">Categoria prioritária</option>
                  <option value="campaign_preference">Preferência de campanha</option>
                  <option value="disclosure_rule">Regra de divulgação</option>
                  <option value="user_preference">Preferência do administrador</option>
                  <option value="operational_note">Nota operacional</option>
                </select>
                <input
                  type="text"
                  name="memory_key"
                  required
                  placeholder="Chave (ex.: tom_de_voz, categoria_foco)"
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <input
                type="text"
                name="memory_value"
                required
                placeholder="Valor (ex.: Priorizar tecnologia e casa abaixo de R$ 150)"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={isPending}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Salvar na memória
              </button>
            </form>

            {memory.length === 0 ? (
              <p className="text-xs text-slate-500">Nenhuma preferência cadastrada ainda.</p>
            ) : (
              <div className="space-y-2">
                {memory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{item.memory_key}</span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                          {item.memory_category}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                            item.verification_status === "confirmed_user"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-800"
                          }`}
                        >
                          {item.verification_status}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700">{item.memory_value}</p>
                    </div>
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() =>
                        startTransition(async () => {
                          await deleteAgentMemoryAction(item.id);
                          setBannerMsg(`Memória "${item.memory_key}" removida.`);
                        })
                      }
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      aria-label="Remover memória"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
