"use client";

import { useState, useTransition, type FormEvent } from "react";
import { KeyRound, Link2, Plus, Trash2 } from "lucide-react";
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
} from "@/components/ui/primitives";
import {
  createAffiliateAccountAction,
  deleteAffiliateAccountAction,
} from "@/app/(app)/actions";
import { formatDateTimeBR } from "@/lib/utils";
import type { AffiliateAccount, Marketplace } from "@/types/database";

export function AffiliateAccountsManager({
  accounts,
  marketplaces,
}: {
  accounts: AffiliateAccount[];
  marketplaces: Marketplace[];
}) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [marketplaceId, setMarketplaceId] = useState(marketplaces[0]?.id ?? "");
  const [accountLabel, setAccountLabel] = useState("");
  const [affiliateTag, setAffiliateTag] = useState("");
  const [trackingId, setTrackingId] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "pending_verification">("active");
  const [isDefault, setIsDefault] = useState(true);
  const [credentialEnvRef, setCredentialEnvRef] = useState("");

  const marketplaceMap = new Map(marketplaces.map((m) => [m.id, m.name]));

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const res = await createAffiliateAccountAction({
        marketplace_id: marketplaceId,
        account_label: accountLabel,
        affiliate_tag: affiliateTag,
        tracking_id: trackingId,
        status,
        is_default: isDefault,
        credential_env_ref: credentialEnvRef.toUpperCase(),
      });
      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        setAccountLabel("");
        setAffiliateTag("");
        setTrackingId("");
        setCredentialEnvRef("");
      }
    });
  }

  function handleDelete(id: string, label: string) {
    if (!window.confirm(`Remover a conta de afiliado "${label}"?`)) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteAffiliateAccountAction(id);
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      {/* Formulário de cadastro */}
      <Card className="lg:col-span-1">
        <CardHeader>
          <CardTitle>Nova conta de afiliado</CardTitle>
          <CardDescription>
            Armazene apenas tags públicas aqui. Chaves secretas ficam exclusivamente nas variáveis
            de ambiente do backend.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {feedback ? (
            <Alert tone={feedback.ok ? "success" : "danger"} className="mb-4">
              {feedback.message}
            </Alert>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label htmlFor="acc_marketplace" className="mb-1.5">
                Marketplace *
              </Label>
              <Select
                id="acc_marketplace"
                value={marketplaceId}
                onChange={(e) => setMarketplaceId(e.target.value)}
                required
              >
                {marketplaces.map((mkt) => (
                  <option key={mkt.id} value={mkt.id}>
                    {mkt.name}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="acc_label" className="mb-1.5">
                Nome da conta *
              </Label>
              <Input
                id="acc_label"
                value={accountLabel}
                onChange={(e) => setAccountLabel(e.target.value)}
                placeholder="Ex.: Conta Principal Amazon BR"
                required
              />
            </div>

            <div>
              <Label htmlFor="acc_tag" className="mb-1.5">
                Tag / ID de afiliado *
              </Label>
              <Input
                id="acc_tag"
                value={affiliateTag}
                onChange={(e) => setAffiliateTag(e.target.value)}
                placeholder="Ex.: seuperfil-20"
                required
              />
            </div>

            <div>
              <Label htmlFor="acc_tracking" className="mb-1.5">
                Tracking ID / Sub-ID (opcional)
              </Label>
              <Input
                id="acc_tracking"
                value={trackingId}
                onChange={(e) => setTrackingId(e.target.value)}
                placeholder="Ex.: ig-stories"
              />
            </div>

            <div>
              <Label htmlFor="acc_status" className="mb-1.5">
                Status
              </Label>
              <Select
                id="acc_status"
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as "active" | "inactive" | "pending_verification")
                }
              >
                <option value="active">Ativa</option>
                <option value="pending_verification">Aguardando verificação</option>
                <option value="inactive">Inativa</option>
              </Select>
            </div>

            <div>
              <Label htmlFor="acc_env" className="mb-1.5">
                Referência de variável no backend (opcional)
              </Label>
              <Input
                id="acc_env"
                value={credentialEnvRef}
                onChange={(e) => setCredentialEnvRef(e.target.value)}
                placeholder="Ex.: AMAZON_PARTNER_TAG"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Apenas o nome da variável de ambiente, nunca o token real.
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Definir como conta padrão deste marketplace
            </label>

            <Button type="submit" className="w-full" disabled={isPending}>
              <Plus className="h-4 w-4" />
              {isPending ? "Salvando..." : "Adicionar conta"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Lista de contas */}
      <div className="space-y-4 lg:col-span-2">
        <Alert tone="info" title="Segurança de credenciais">
          Por política de segurança, tokens e segredos de APIs de afiliados nunca são salvos no
          navegador nem em texto puro no formulário. Use apenas identificadores públicos aqui e
          configure chaves no servidor (<code className="font-mono">.env.local</code>).
        </Alert>

        {accounts.length === 0 ? (
          <EmptyState
            icon={<Link2 className="h-6 w-6" />}
            title="Nenhuma conta de afiliado cadastrada"
            description="Cadastre suas contas de Mercado Livre, Shopee e Amazon ao lado para vincular aos seus achadinhos."
          />
        ) : (
          <div className="space-y-3">
            {accounts.map((acc) => (
              <Card key={acc.id}>
                <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-slate-900">{acc.account_label}</h3>
                      <Badge tone="brand">
                        {marketplaceMap.get(acc.marketplace_id) ?? "Marketplace"}
                      </Badge>
                      {acc.is_default ? <Badge tone="info">Padrão</Badge> : null}
                      <Badge
                        tone={
                          acc.status === "active"
                            ? "success"
                            : acc.status === "pending_verification"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {acc.status === "active"
                          ? "Ativa"
                          : acc.status === "pending_verification"
                            ? "Em verificação"
                            : "Inativa"}
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-600">
                      Tag/ID: <code className="font-mono font-medium">{acc.affiliate_tag}</code>
                      {acc.tracking_id ? (
                        <>
                          {" "}
                          · Tracking: <code className="font-mono">{acc.tracking_id}</code>
                        </>
                      ) : null}
                    </p>
                    {acc.credential_env_ref ? (
                      <p className="flex items-center gap-1 text-[11px] text-slate-500">
                        <KeyRound className="h-3 w-3" />
                        Env backend: <code className="font-mono">{acc.credential_env_ref}</code>
                      </p>
                    ) : null}
                    <p className="text-[11px] text-slate-400">
                      Criada em {formatDateTimeBR(acc.created_at)}
                    </p>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isPending}
                    onClick={() => handleDelete(acc.id, acc.account_label)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    Remover
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
