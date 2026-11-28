"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ExternalLink,
  Instagram,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlink,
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
} from "@/components/ui/primitives";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import type { SocialAccount } from "@/types/database";

const REQUIRED_SCOPES_INFO = [
  { key: "instagram_basic", label: "Leitura básica da conta Instagram Business" },
  { key: "instagram_content_publish", label: "Publicação oficial de Feed, Reels e Stories" },
  { key: "pages_show_list", label: "Listagem de Páginas do Facebook vinculadas" },
  { key: "pages_read_engagement", label: "Leitura de metadados e validação da Página" },
  { key: "business_management", label: "Acesso ao Portfólio Empresarial (Meta Business Suite)" },
];

export function InstagramConnectManager({
  account,
  oauthReady,
  missingEnvVars,
  redirectUri,
  oauthError,
  oauthSuccess,
}: {
  account: SocialAccount | null;
  oauthReady: boolean;
  missingEnvVars: string[];
  redirectUri: string;
  oauthError?: string | null;
  oauthSuccess?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"verify" | "disconnect" | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(
    oauthError
      ? { ok: false, message: oauthError }
      : oauthSuccess
        ? { ok: true, message: "Conexão OAuth oficial com o Instagram Business concluída!" }
        : null
  );

  const isConnected = account?.connection_status === "connected";
  const hasInsufficientPerms = account?.connection_status === "insufficient_permissions";
  const isExpired = account?.connection_status === "expired";

  async function handleVerify() {
    setBusy("verify");
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/instagram/verify", { method: "POST" });
      const data = (await res.json()) as { ok: boolean; message: string };
      setFeedback({ ok: data.ok, message: data.message });
      router.refresh();
    } catch {
      setFeedback({ ok: false, message: "Erro ao verificar token/permissões na Meta." });
    } finally {
      setBusy(null);
    }
  }

  async function handleDisconnect() {
    if (!window.confirm("Desconectar a conta Instagram Business e revogar os tokens no cofre?")) {
      return;
    }
    setBusy("disconnect");
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/instagram/disconnect", { method: "POST" });
      const data = (await res.json()) as { ok: boolean; message: string };
      setFeedback({ ok: data.ok, message: data.message });
      router.refresh();
    } catch {
      setFeedback({ ok: false, message: "Erro ao desconectar conta." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {!oauthReady ? (
        <Alert tone="warning" title="Configuração de ambiente pendente no backend">
          <p>
            Para iniciar o fluxo OAuth oficial da Meta sem simulações, preencha no backend (
            <code className="font-mono">.env.local</code> / variáveis do servidor):{" "}
            <strong>{missingEnvVars.join(", ")}</strong>.
          </p>
          <p className="mt-1">
            Redirect URI oficial para cadastrar no Meta Developers:{" "}
            <code className="font-mono font-semibold">{redirectUri}</code>
          </p>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Status real da conta conectada */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
                <Instagram className="h-5 w-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Conta Instagram Business</CardTitle>
                  <Badge
                    tone={
                      isConnected
                        ? "success"
                        : hasInsufficientPerms || isExpired
                          ? "danger"
                          : "warning"
                    }
                  >
                    {isConnected
                      ? "Conectada (API Oficial)"
                      : hasInsufficientPerms
                        ? "Permissões insuficientes"
                        : isExpired
                          ? "Token expirado"
                          : "Não conectada"}
                  </Badge>
                </div>
                <CardDescription>
                  Autenticação OAuth oficial via Meta Graph API · Tokens criptografados (AES-256-GCM)
                  somente no backend
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-5">
            {account && account.connection_status !== "disconnected" ? (
              <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs sm:grid-cols-2">
                <div>
                  <p className="text-slate-500">Perfil conectado</p>
                  <p className="mt-0.5 text-sm font-semibold text-slate-900">
                    {account.username ? `@${account.username}` : account.display_name ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Instagram Business Account ID</p>
                  <p className="mt-0.5 font-mono text-slate-800">{account.external_account_id}</p>
                </div>
                <div>
                  <p className="text-slate-500">Validade estimada do token</p>
                  <p className="mt-0.5 font-medium text-slate-800">
                    {account.token_expires_at
                      ? formatSaoPauloDateTime(account.token_expires_at)
                      : "Não informado pela Meta"}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Última verificação</p>
                  <p className="mt-0.5 font-medium text-slate-800">
                    {formatSaoPauloDateTime(account.last_verified_at)}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-5 text-xs text-slate-600">
                Nenhuma conta Instagram Business conectada no momento. Nenhuma conexão é simulada —
                clique no botão abaixo após configurar seu aplicativo no Meta Developers.
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <a
                href="/api/integrations/instagram/connect"
                className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium shadow-sm transition ${
                  oauthReady
                    ? "bg-brand-primary text-brand-primary-foreground hover:opacity-90"
                    : "pointer-events-none bg-slate-200 text-slate-500"
                }`}
              >
                <ExternalLink className="h-4 w-4" />
                {isConnected ? "Reconectar via Meta OAuth" : "Conectar Instagram Business"}
              </a>

              {account && account.connection_status !== "disconnected" ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={handleVerify}
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${busy === "verify" ? "animate-spin" : ""}`}
                    />
                    Verificar permissões / Renovar token
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={handleDisconnect}
                  >
                    <Unlink className="h-4 w-4 text-red-600" />
                    Desconectar conta
                  </Button>
                </>
              ) : null}
            </div>
          </CardContent>
        </Card>

        {/* Checklist de permissões Meta */}
        <Card>
          <CardHeader>
            <CardTitle>Permissões da Meta</CardTitle>
            <CardDescription>Escopos exigidos para Feed, Reels e Stories</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {REQUIRED_SCOPES_INFO.map((scope) => {
              const granted = account?.granted_scopes?.includes(scope.key) ?? false;
              const missing = account?.missing_scopes?.includes(scope.key) ?? false;
              return (
                <div
                  key={scope.key}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-white p-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <code className="font-mono font-semibold text-slate-800">{scope.key}</code>
                    <p className="mt-0.5 text-[11px] text-slate-500">{scope.label}</p>
                  </div>
                  {granted ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  ) : missing ? (
                    <ShieldAlert className="h-4 w-4 shrink-0 text-red-600" />
                  ) : (
                    <ShieldCheck className="h-4 w-4 shrink-0 text-slate-300" />
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
