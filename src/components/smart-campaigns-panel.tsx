"use client";

import { useState, useTransition } from "react";
import { Megaphone, Plus, ShieldCheck } from "lucide-react";
import { createSmartCampaignAction } from "@/app/(app)/central-inteligencia/actions";
import type { SmartCampaignRow } from "@/types/agents";

const CAMPAIGN_PRESETS = [
  { name: "Achadinhos do dia", category: "", maxPrice: "" },
  { name: "Semana da tecnologia", category: "tecnologia", maxPrice: "" },
  { name: "Ofertas para casa", category: "casa", maxPrice: "" },
  { name: "Produtos de beleza", category: "beleza", maxPrice: "" },
  { name: "Cuidados pessoais", category: "cuidados pessoais", maxPrice: "" },
  { name: "Ofertas abaixo de R$ 100", category: "", maxPrice: "100" },
];

interface Props {
  campaigns: SmartCampaignRow[];
}

export function SmartCampaignsPanel({ campaigns }: Props) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [maxPrice, setMaxPrice] = useState("");

  return (
    <div className="space-y-6">
      {/* Formulário de criação assistida pelo Agente de Marketing */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <Megaphone className="h-4 w-4 text-slate-700" />
              Criar Campanha Inteligente em Lote
            </h3>
            <p className="text-xs text-slate-500">
              O Agente de Marketing seleciona produtos válidos cadastrados, confere links/preços,
              prepara textos e artes e envia tudo para aprovação humana (sem publicar automaticamente).
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-700">
            <ShieldCheck className="h-3.5 w-3.5" />
            Aprovação humana obrigatória
          </span>
        </div>

        <div className="mb-4 flex flex-wrap gap-1.5">
          {CAMPAIGN_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => {
                setName(preset.name);
                setCategory(preset.category);
                setMaxPrice(preset.maxPrice);
              }}
              className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
            >
              {preset.name}
            </button>
          ))}
        </div>

        <form
          action={(fd) => {
            startTransition(async () => {
              const res = await createSmartCampaignAction(fd);
              setFeedback(
                res.ok
                  ? res.headline ?? "Campanha preparada e enviada para aprovação."
                  : res.error ?? "Não foi possível criar campanha."
              );
            });
          }}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
        >
          <input
            type="text"
            name="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome da campanha"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="text"
            name="category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Categoria (ex.: tecnologia, beleza)"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="number"
            name="max_price"
            min={1}
            step="0.01"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Preço máx. R$ (opcional)"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <input
            type="number"
            name="content_quantity"
            min={1}
            max={10}
            defaultValue={5}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs"
          />
          <button
            type="submit"
            disabled={isPending}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {isPending ? "Montando..." : "Montar campanha"}
          </button>
        </form>

        {feedback ? (
          <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{feedback}</p>
        ) : null}
      </section>

      {/* Lista de campanhas */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-slate-900">Campanhas Inteligentes</h3>
        {campaigns.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhuma campanha inteligente criada ainda. Use os modelos acima ou peça ao Assistente Central no chat.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {campaigns.map((camp) => (
              <div
                key={camp.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{camp.name}</p>
                    <p className="text-[11px] text-slate-500">
                      Código: {camp.campaign_code} • {camp.content_quantity} conteúdo(s) •{" "}
                      {camp.category || "Todas as categorias"}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      camp.status === "approved" || camp.status === "active"
                        ? "bg-emerald-100 text-emerald-700"
                        : camp.status === "pending_approval"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {camp.status}
                  </span>
                </div>
                {camp.objective ? (
                  <p className="mt-2 text-xs text-slate-600">{camp.objective}</p>
                ) : null}
                <p className="mt-2 text-[11px] text-slate-500">
                  Canais: {(camp.channels ?? []).join(", ")} • Criada em{" "}
                  {new Date(camp.created_at).toLocaleDateString("pt-BR")}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
