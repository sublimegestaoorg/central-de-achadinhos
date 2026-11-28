"use client";

import { useState, useTransition, type FormEvent } from "react";
import { CheckCircle2, Plus, ShieldAlert, ShieldCheck, Store } from "lucide-react";
import {
  Alert,
  Badge,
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
import {
  createComplianceRuleAction,
  toggleComplianceRuleAction,
  toggleMarketplaceActiveAction,
} from "@/app/(app)/actions";
import { getMarketplaceAdapter } from "@/lib/marketplaces/adapters";
import type { ComplianceRule, Marketplace } from "@/types/database";

export function MarketplacesManager({
  marketplaces,
  rules,
  backendConfiguredMap,
}: {
  marketplaces: Marketplace[];
  rules: ComplianceRule[];
  backendConfiguredMap: Record<string, boolean>;
}) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [addingForMkt, setAddingForMkt] = useState<string | null>(null);
  const [ruleCode, setRuleCode] = useState("");
  const [ruleTitle, setRuleTitle] = useState("");
  const [ruleDescription, setRuleDescription] = useState("");
  const [ruleSeverity, setRuleSeverity] = useState<"info" | "warning" | "blocking">("warning");

  function handleToggleMarketplace(id: string, nextActive: boolean) {
    setFeedback(null);
    startTransition(async () => {
      const res = await toggleMarketplaceActiveAction(id, nextActive);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  function handleToggleRule(id: string, nextActive: boolean) {
    setFeedback(null);
    startTransition(async () => {
      const res = await toggleComplianceRuleAction(id, nextActive);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  function handleCreateRule(event: FormEvent, marketplaceId: string) {
    event.preventDefault();
    setFeedback(null);
    startTransition(async () => {
      const res = await createComplianceRuleAction({
        marketplace_id: marketplaceId,
        rule_code: ruleCode.toUpperCase(),
        title: ruleTitle,
        description: ruleDescription,
        severity: ruleSeverity,
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setAddingForMkt(null);
        setRuleCode("");
        setRuleTitle("");
        setRuleDescription("");
        setRuleSeverity("warning");
      }
    });
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6">
        {marketplaces.map((mkt) => {
          const adapter = getMarketplaceAdapter(mkt.adapter_key);
          const mktRules = rules.filter((r) => r.marketplace_id === mkt.id);
          const hasBackendCreds = backendConfiguredMap[mkt.adapter_key] ?? false;

          return (
            <Card key={mkt.id}>
              <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                    <Store className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{mkt.name}</CardTitle>
                      <Badge tone="neutral">{mkt.code}</Badge>
                      <Badge tone={mkt.is_active ? "success" : "neutral"}>
                        {mkt.is_active ? "Ativo" : "Inativo"}
                      </Badge>
                      <Badge tone={hasBackendCreds ? "info" : "warning"}>
                        {hasBackendCreds
                          ? "Credenciais de backend detectadas"
                          : "Adaptador pronto (API não conectada)"}
                      </Badge>
                    </div>
                    <CardDescription className="mt-1">
                      {adapter?.officialProgramName ?? "Marketplace configurável"} · Domínios:{" "}
                      {adapter ? adapter.allowedDomains.join(", ") : mkt.base_url ?? "—"}
                    </CardDescription>
                  </div>
                </div>

                <Button
                  type="button"
                  size="sm"
                  variant={mkt.is_active ? "outline" : "primary"}
                  disabled={isPending}
                  onClick={() => handleToggleMarketplace(mkt.id, !mkt.is_active)}
                >
                  {mkt.is_active ? "Desativar" : "Ativar"}
                </Button>
              </CardHeader>

              <CardContent className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Adaptador futuro */}
                <div className="space-y-3 rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <CheckCircle2 className="h-4 w-4" />
                    Adaptador de integração futuro ({mkt.adapter_key})
                  </div>
                  {adapter ? (
                    <>
                      <ul className="space-y-1.5 text-xs text-slate-600">
                        {adapter.phase2Capabilities.map((cap) => (
                          <li key={cap} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
                            <span>{cap}</span>
                          </li>
                        ))}
                      </ul>
                      <div className="border-t border-slate-200/70 pt-3">
                        <p className="text-[11px] font-medium text-slate-500">
                          Variáveis de ambiente esperadas somente no backend (Fase 2):
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {adapter.requiredBackendEnvVars.map((envVar) => (
                            <code
                              key={envVar}
                              className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200"
                            >
                              {envVar}
                            </code>
                          ))}
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Adaptador customizado aguardando definição.
                    </p>
                  )}
                </div>

                {/* Regras de conformidade */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                      <ShieldCheck className="h-4 w-4" />
                      Regras de conformidade ({mktRules.length})
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        setAddingForMkt(addingForMkt === mkt.id ? null : mkt.id)
                      }
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Nova regra
                    </Button>
                  </div>

                  {addingForMkt === mkt.id ? (
                    <form
                      onSubmit={(e) => handleCreateRule(e, mkt.id)}
                      className="space-y-3 rounded-xl border border-slate-200 bg-white p-3"
                    >
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                          <Label className="mb-1">Código (MAIÚSCULAS)</Label>
                          <Input
                            value={ruleCode}
                            onChange={(e) => setRuleCode(e.target.value)}
                            placeholder="EX_REGRA_01"
                            required
                          />
                        </div>
                        <div>
                          <Label className="mb-1">Severidade</Label>
                          <Select
                            value={ruleSeverity}
                            onChange={(e) =>
                              setRuleSeverity(e.target.value as "info" | "warning" | "blocking")
                            }
                          >
                            <option value="info">Informativa</option>
                            <option value="warning">Aviso</option>
                            <option value="blocking">Obrigatória (bloqueante)</option>
                          </Select>
                        </div>
                      </div>
                      <div>
                        <Label className="mb-1">Título</Label>
                        <Input
                          value={ruleTitle}
                          onChange={(e) => setRuleTitle(e.target.value)}
                          placeholder="Resumo da regra de conformidade"
                          required
                        />
                      </div>
                      <div>
                        <Label className="mb-1">Descrição</Label>
                        <Textarea
                          rows={2}
                          value={ruleDescription}
                          onChange={(e) => setRuleDescription(e.target.value)}
                          placeholder="Explique o que deve ser verificado antes de publicar."
                          required
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setAddingForMkt(null)}
                        >
                          Cancelar
                        </Button>
                        <Button type="submit" size="sm" disabled={isPending}>
                          Salvar regra
                        </Button>
                      </div>
                    </form>
                  ) : null}

                  <ul className="space-y-2">
                    {mktRules.map((rule) => (
                      <li
                        key={rule.id}
                        className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-white p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ShieldAlert className="h-3.5 w-3.5 text-slate-500" />
                            <span className="text-xs font-semibold text-slate-900">
                              {rule.title}
                            </span>
                            <Badge
                              tone={
                                rule.severity === "blocking"
                                  ? "danger"
                                  : rule.severity === "warning"
                                    ? "warning"
                                    : "info"
                              }
                            >
                              {rule.severity === "blocking"
                                ? "Obrigatória"
                                : rule.severity === "warning"
                                  ? "Aviso"
                                  : "Info"}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-slate-600">
                            {rule.description}
                          </p>
                          <p className="mt-1 font-mono text-[10px] text-slate-400">
                            {rule.rule_code}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => handleToggleRule(rule.id, !rule.is_active)}
                          className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-medium ${
                            rule.is_active
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {rule.is_active ? "Ativa" : "Inativa"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
