"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Bot, MessageSquarePlus, Send, ShieldCheck, Sparkles, User } from "lucide-react";
import type {
  AiConversationRow,
  AiMessageRow,
  StructuredAgentResponse,
} from "@/types/agents";

const QUICK_PROMPTS = [
  "Encontre as melhores ofertas de hoje.",
  "Analise os produtos que mais venderam.",
  "Prepare uma campanha para produtos de beleza.",
  "Identifique produtos com queda de preço.",
  "Analise meu desempenho da semana.",
  "Prepare 10 sugestões de achadinhos.",
  "Verifique se existe alguma publicação com erro.",
  "Mostre quais campanhas precisam de atenção.",
];

const AGENT_LABELS: Record<string, string> = {
  central_assistant: "Assistente Central",
  radar_agent: "Agente Radar",
  marketing_agent: "Agente de Marketing",
  analyst_agent: "Agente Analista",
  operations_agent: "Agente de Operações",
};

interface Props {
  conversations: AiConversationRow[];
  initialMessages: AiMessageRow[];
  geminiConfigured: boolean;
}

export function AgentChatPanel({ conversations, initialMessages, geminiConfigured }: Props) {
  const router = useRouter();
  const [selectedConvId, setSelectedConvId] = useState<string | null>(
    conversations[0]?.id ?? null
  );
  const [messages, setMessages] = useState<AiMessageRow[]>(initialMessages);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const visibleMessages = selectedConvId
    ? messages.filter((m) => m.conversation_id === selectedConvId)
    : [];

  async function sendMessage(textToSend?: string) {
    const content = (textToSend ?? input).trim();
    if (!content || sending) return;

    setSending(true);
    setErrorMsg(null);
    setInput("");

    try {
      const res = await fetch("/api/agents/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: content,
          conversationId: selectedConvId,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        conversationId?: string | null;
        response?: StructuredAgentResponse;
      };

      if (!json.ok || !json.response) {
        setErrorMsg(json.error ?? "Não foi possível processar a solicitação.");
        return;
      }

      const convId = json.conversationId ?? selectedConvId ?? "local";
      setSelectedConvId(convId);

      const nowIso = new Date().toISOString();
      const userMsg: AiMessageRow = {
        id: `u_${Date.now()}`,
        user_id: "",
        conversation_id: convId,
        role: "user",
        agent_slug: null,
        content,
        structured_payload: {},
        created_at: nowIso,
      };
      const assistantMsg: AiMessageRow = {
        id: `a_${Date.now() + 1}`,
        user_id: "",
        conversation_id: convId,
        role: "assistant",
        agent_slug: json.response.routedAgents[0] ?? "central_assistant",
        content: json.response.answer,
        structured_payload: json.response as unknown as Record<string, unknown>,
        created_at: nowIso,
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      router.refresh();
    } catch {
      setErrorMsg("Erro de rede ao consultar o Assistente Central.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Histórico de conversas */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-3">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Conversas</h3>
          <button
            type="button"
            onClick={() => setSelectedConvId(null)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Nova
          </button>
        </div>
        {conversations.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhuma conversa registrada ainda. Envie sua primeira solicitação ao Assistente Central.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {conversations.slice(0, 12).map((conv) => (
              <li key={conv.id}>
                <button
                  type="button"
                  onClick={() => setSelectedConvId(conv.id)}
                  className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                    selectedConvId === conv.id
                      ? "bg-slate-900 font-medium text-white"
                      : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <p className="truncate">{conv.title}</p>
                  <p className="mt-0.5 text-[10px] opacity-75">
                    {AGENT_LABELS[conv.last_agent_slug ?? "central_assistant"] ?? "Assistente Central"}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Área principal do chat */}
      <div className="flex flex-col rounded-xl border border-slate-200 bg-white lg:col-span-9">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-slate-800" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Assistente Central (Coordenador)</p>
              <p className="text-xs text-slate-500">
                Orquestra Agente Radar, Marketing, Analista e Operações usando apenas dados reais.
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
              geminiConfigured
                ? "bg-emerald-50 text-emerald-700"
                : "bg-amber-50 text-amber-800"
            }`}
          >
            <Sparkles className="h-3 w-3" />
            {geminiConfigured
              ? "Gemini ativo + Dados Reais"
              : "Modo Determinístico (Dados Reais — configure GEMINI_API_KEY para síntese IA)"}
          </span>
        </div>

        {/* Sugestões rápidas */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
          <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-slate-500">
            Solicitações rápidas em linguagem natural
          </p>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => void sendMessage(q)}
                className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* Mensagens */}
        <div className="max-h-[460px] flex-1 space-y-4 overflow-y-auto p-4">
          {visibleMessages.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center">
              <Bot className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-2 text-sm font-medium text-slate-800">
                Converse com o Assistente Central
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Peça análises de ofertas, campanhas em lote, auditoria de erros ou resultados da semana.
                Nenhuma ação externa será publicada sem sua aprovação.
              </p>
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const structured = msg.structured_payload as unknown as
                | Partial<StructuredAgentResponse>
                | undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-3xl rounded-xl px-4 py-3 text-sm ${
                      msg.role === "user"
                        ? "bg-slate-900 text-white"
                        : "border border-slate-200 bg-slate-50 text-slate-800"
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-1.5 text-[11px] opacity-75">
                      {msg.role === "user" ? (
                        <>
                          <User className="h-3 w-3" />
                          <span>Você</span>
                        </>
                      ) : (
                        <>
                          <Bot className="h-3 w-3" />
                          <span>
                            {AGENT_LABELS[msg.agent_slug ?? "central_assistant"] ?? "Assistente Central"}
                          </span>
                          {structured?.modelUsed ? (
                            <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-slate-600">
                              {structured.modelUsed}
                            </span>
                          ) : null}
                        </>
                      )}
                    </div>

                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

                    {msg.role === "assistant" && structured ? (
                      <div className="mt-3 space-y-2 border-t border-slate-200 pt-2.5 text-xs">
                        {structured.routedAgents && structured.routedAgents.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {structured.routedAgents.map((slug) => (
                              <span
                                key={slug}
                                className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700"
                              >
                                {AGENT_LABELS[slug] ?? slug}
                              </span>
                            ))}
                          </div>
                        ) : null}

                        {structured.estimates && structured.estimates.length > 0 ? (
                          <div className="rounded-lg bg-amber-50 p-2 text-amber-900">
                            <p className="font-semibold">Estimativas (não recebidas):</p>
                            {structured.estimates.map((e, i) => (
                              <p key={i}>• {e}</p>
                            ))}
                          </div>
                        ) : null}

                        {structured.hypotheses && structured.hypotheses.length > 0 ? (
                          <div className="rounded-lg bg-blue-50 p-2 text-blue-900">
                            <p className="font-semibold">Hipóteses:</p>
                            {structured.hypotheses.map((h, i) => (
                              <p key={i}>• {h}</p>
                            ))}
                          </div>
                        ) : null}

                        {structured.pendingApprovals && structured.pendingApprovals.length > 0 ? (
                          <div className="flex items-start gap-1.5 rounded-lg bg-emerald-50 p-2 text-emerald-900">
                            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                            <div>
                              <p className="font-semibold">Enviado para aprovação humana:</p>
                              {structured.pendingApprovals.map((a, i) => (
                                <p key={i}>• {a.title}</p>
                              ))}
                            </div>
                          </div>
                        ) : null}

                        {structured.limitations && structured.limitations.length > 0 ? (
                          <p className="text-[11px] text-slate-500">
                            Limitações: {structured.limitations.join(" ")}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="border-t border-slate-100 p-3"
        >
          {errorMsg ? (
            <p className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-xs text-red-700">{errorMsg}</p>
          ) : null}
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ex.: Prepare uma campanha de tecnologia com 5 produtos ou analise meu desempenho da semana..."
              className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || input.trim().length < 2}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {sending ? "Analisando..." : "Enviar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
