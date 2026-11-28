"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Send,
  Share2,
  ShieldCheck,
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
  Label,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { recordWhatsAppAssistedShareAction } from "@/app/(app)/actions";
import { buildWhatsAppAssistedShare } from "@/lib/social/whatsapp";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import type { WhatsAppShareMode, WhatsAppShareState } from "@/types/database";

export interface WhatsAppApprovedJobItem {
  id: string;
  product_title: string;
  marketplace_name: string;
  caption: string;
  affiliate_url: string | null;
  signedMediaUrl: string | null;
  status: string;
  whatsapp_share_state: WhatsAppShareState | null;
  whatsapp_shared_at: string | null;
}

export function WhatsAppShareManager({
  approvedJobs,
  cloudApiReady,
  initialJobId,
}: {
  approvedJobs: WhatsAppApprovedJobItem[];
  cloudApiReady: boolean;
  initialJobId?: string | null;
}) {
  const [selectedJobId, setSelectedJobId] = useState(
    initialJobId && approvedJobs.some((j) => j.id === initialJobId)
      ? initialJobId
      : approvedJobs[0]?.id ?? ""
  );
  const [mode, setMode] = useState<WhatsAppShareMode>("status");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  // Módulo opcional WhatsApp Cloud API (mensagens individuais com opt-in)
  const [showCloudModule, setShowCloudModule] = useState(false);
  const [cloudPhone, setCloudPhone] = useState("");
  const [cloudTemplate, setCloudTemplate] = useState("");
  const [cloudOptIn, setCloudOptIn] = useState(false);
  const [cloudSending, setCloudSending] = useState(false);

  const selectedJob = useMemo(
    () => approvedJobs.find((j) => j.id === selectedJobId) ?? null,
    [approvedJobs, selectedJobId]
  );

  const sharePayload = useMemo(() => {
    if (!selectedJob) return null;
    return buildWhatsAppAssistedShare({
      mode,
      productTitle: selectedJob.product_title,
      caption: selectedJob.caption,
      affiliateUrl: selectedJob.affiliate_url,
      recipientPhone: mode === "individual_assisted" ? recipientPhone : undefined,
    });
  }, [selectedJob, mode, recipientPhone]);

  async function handleCopyText() {
    if (!sharePayload) return;
    await navigator.clipboard.writeText(sharePayload.messageText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleNativeShare() {
    if (!selectedJob || !sharePayload) return;

    startTransition(async () => {
      await recordWhatsAppAssistedShareAction({
        jobId: selectedJob.id,
        mode,
        state: "initiated",
      });
    });

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        const shareData: ShareData = {
          title: selectedJob.product_title,
          text: sharePayload.messageText,
        };

        if (selectedJob.signedMediaUrl && typeof navigator.canShare === "function") {
          try {
            const imgRes = await fetch(selectedJob.signedMediaUrl);
            const blob = await imgRes.blob();
            const file = new File([blob], "achadinho-status.png", { type: blob.type || "image/png" });
            if (navigator.canShare({ files: [file] })) {
              shareData.files = [file];
            }
          } catch {
            // Compartilha apenas o texto se não for possível anexar o arquivo
          }
        }

        await navigator.share(shareData);
        setFeedback({
          ok: true,
          message:
            'Compartilhamento nativo aberto! Após concluir no WhatsApp Business App, clique em "Marcar como compartilhado".',
        });
        return;
      } catch {
        // Fallback para link oficial wa.me
      }
    }

    window.open(sharePayload.waMeUrl, "_blank", "noopener,noreferrer");
    setFeedback({
      ok: true,
      message:
        'Fluxo oficial do WhatsApp aberto e registrado como iniciado. Clique em "Marcar como compartilhado" após concluir o envio.',
    });
  }

  function handleConfirmShared() {
    if (!selectedJob) return;
    setFeedback(null);
    startTransition(async () => {
      const res = await recordWhatsAppAssistedShareAction({
        jobId: selectedJob.id,
        mode,
        state: "shared_confirmed",
      });
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  async function handleCloudSend(event: FormEvent) {
    event.preventDefault();
    if (!selectedJob) return;
    setCloudSending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/integrations/whatsapp/cloud-send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          publication_job_id: selectedJob.id,
          recipient_phone: cloudPhone,
          template_name: cloudTemplate,
          language_code: "pt_BR",
          body_parameters: [selectedJob.product_title, selectedJob.affiliate_url ?? ""],
          opt_in_confirmed: cloudOptIn,
        }),
      });
      const data = (await res.json()) as { ok: boolean; message: string };
      setFeedback({ ok: data.ok, message: data.message });
    } catch {
      setFeedback({ ok: false, message: "Erro ao enviar pela WhatsApp Cloud API." });
    } finally {
      setCloudSending(false);
    }
  }

  return (
    <div className="space-y-6">
      <Alert tone="info" title="Conformidade WhatsApp Business App (sem automação não oficial)">
        A API oficial da Meta <strong>não</strong> publica automaticamente no Status e{" "}
        <strong>não</strong> envia mensagens livremente em grupos. Por segurança da sua conta,
        Status e Grupos funcionam via compartilhamento assistido nativo no aparelho. A WhatsApp
        Cloud API permanece disponível apenas como módulo opcional para mensagens individuais com
        consentimento (opt-in) e templates aprovados pela Meta.
      </Alert>

      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {approvedJobs.length === 0 ? (
        <EmptyState
          icon={<MessageCircle className="h-6 w-6" />}
          title="Nenhuma oferta aprovada pronta para compartilhar"
          description="Aprove primeiro uma oferta na Central de Aprovação para liberar o compartilhamento assistido no WhatsApp Business."
          action={
            <Link
              href="/aprovacao"
              className="inline-flex h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-medium text-brand-primary-foreground"
            >
              Ir para Central de Aprovação
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Configuração do compartilhamento assistido */}
          <Card className="lg:col-span-7">
            <CardHeader>
              <CardTitle>Compartilhamento assistido (WhatsApp Business App)</CardTitle>
              <CardDescription>
                Selecione uma oferta aprovada, escolha o formato e compartilhe diretamente pelo
                aparelho.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="mb-1.5">Oferta aprovada</Label>
                <Select
                  value={selectedJobId}
                  onChange={(e) => setSelectedJobId(e.target.value)}
                >
                  {approvedJobs.map((job) => (
                    <option key={job.id} value={job.id}>
                      {job.product_title} ({job.marketplace_name}) — {job.status}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <Label className="mb-1.5">Modo de compartilhamento</Label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      { key: "status", label: "Status", desc: "Imagem + texto assistido" },
                      { key: "group", label: "Grupos", desc: "Seleção manual do grupo" },
                      {
                        key: "individual_assisted",
                        label: "Individual",
                        desc: "Contato autorizado",
                      },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setMode(item.key)}
                      className={`rounded-lg border p-2.5 text-left transition ${
                        mode === item.key
                          ? "border-brand-primary bg-brand-secondary/70"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <p className="text-xs font-semibold text-slate-900">{item.label}</p>
                      <p className="text-[11px] text-slate-500">{item.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {mode === "individual_assisted" ? (
                <div>
                  <Label className="mb-1.5">Telefone do contato (opcional, DDI+DDD+Número)</Label>
                  <Input
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    placeholder="5511999999999"
                  />
                </div>
              ) : null}

              {sharePayload ? (
                <>
                  <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                    {sharePayload.disclaimer}
                  </p>

                  <div>
                    <Label className="mb-1.5">
                      Mensagem pronta (link de afiliado preservado integralmente)
                    </Label>
                    <Textarea rows={7} readOnly value={sharePayload.messageText} />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button type="button" onClick={handleNativeShare} disabled={isPending}>
                      <Share2 className="h-4 w-4" />
                      Compartilhar no aparelho / WhatsApp
                    </Button>
                    <Button type="button" variant="outline" onClick={handleCopyText}>
                      {copied ? (
                        <>
                          <Check className="h-4 w-4 text-emerald-600" />
                          Copiado
                        </>
                      ) : (
                        <>
                          <Copy className="h-4 w-4" />
                          Copiar texto
                        </>
                      )}
                    </Button>
                    <a
                      href={sharePayload.waMeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Abrir wa.me
                    </a>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                    <div className="text-xs text-slate-500">
                      Status do compartilhamento:{" "}
                      <Badge
                        tone={
                          selectedJob?.whatsapp_share_state === "shared_confirmed"
                            ? "success"
                            : selectedJob?.whatsapp_share_state === "initiated"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {selectedJob?.whatsapp_share_state === "shared_confirmed"
                          ? `Confirmado em ${formatSaoPauloDateTime(selectedJob.whatsapp_shared_at)}`
                          : selectedJob?.whatsapp_share_state === "initiated"
                            ? "Iniciado (aguardando confirmação)"
                            : "Não iniciado"}
                      </Badge>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={isPending}
                      onClick={handleConfirmShared}
                    >
                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                      Marcar como compartilhado
                    </Button>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          {/* Prévia da imagem/arte + Módulo opcional Cloud API */}
          <div className="space-y-6 lg:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle>Imagem para Status / Grupo</CardTitle>
                <CardDescription>Arte salva no Estúdio ou imagem do produto</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {selectedJob?.signedMediaUrl ? (
                  <>
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={selectedJob.signedMediaUrl}
                        alt={selectedJob.product_title}
                        className="max-h-72 w-full object-contain"
                      />
                    </div>
                    <a
                      href={selectedJob.signedMediaUrl}
                      download="achadinho-whatsapp.png"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Baixar imagem para postar no Status
                    </a>
                  </>
                ) : (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    Nenhuma arte/imagem anexada a esta publicação. Crie uma arte no Estúdio de
                    criação se desejar compartilhar imagem no Status.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <div>
                  <CardTitle>WhatsApp Cloud API (Opcional)</CardTitle>
                  <CardDescription>
                    Somente mensagens individuais com opt-in e template aprovado
                  </CardDescription>
                </div>
                <Badge tone={cloudApiReady ? "info" : "neutral"}>
                  {cloudApiReady ? "Credenciais detectadas" : "Não configurado"}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowCloudModule((v) => !v)}
                >
                  {showCloudModule ? "Ocultar formulário Cloud API" : "Abrir módulo opcional"}
                </Button>

                {showCloudModule ? (
                  <form onSubmit={handleCloudSend} className="space-y-3 pt-2">
                    <div>
                      <Label className="mb-1">Telefone destinatário (E.164)</Label>
                      <Input
                        value={cloudPhone}
                        onChange={(e) => setCloudPhone(e.target.value)}
                        placeholder="5511999999999"
                        required
                      />
                    </div>
                    <div>
                      <Label className="mb-1">Nome do template aprovado na Meta</Label>
                      <Input
                        value={cloudTemplate}
                        onChange={(e) => setCloudTemplate(e.target.value)}
                        placeholder="ex: alerta_achadinho_autorizado"
                        required
                      />
                    </div>
                    <label className="flex items-start gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={cloudOptIn}
                        onChange={(e) => setCloudOptIn(e.target.checked)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300"
                      />
                      <span className="flex items-start gap-1">
                        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        Confirmo consentimento prévio (opt-in) deste contato individual.
                      </span>
                    </label>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={cloudSending || !cloudOptIn}
                      className="w-full"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {cloudSending ? "Enviando..." : "Enviar template individual"}
                    </Button>
                  </form>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
