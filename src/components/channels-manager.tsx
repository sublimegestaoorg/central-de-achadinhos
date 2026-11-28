"use client";

import { useState, useTransition } from "react";
import { MessageCircle, Radio, Save, ShieldCheck } from "lucide-react";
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
  Textarea,
} from "@/components/ui/primitives";
import { updateSocialChannelAction } from "@/app/(app)/actions";
import { CHANNEL_CAPABILITIES } from "@/lib/channels/definitions";
import type { SocialChannel } from "@/types/database";

function ChannelCard({ channel }: { channel: SocialChannel }) {
  const capability = CHANNEL_CAPABILITIES[channel.channel_type];
  const [name, setName] = useState(channel.name);
  const [identifier, setIdentifier] = useState(channel.handle_or_identifier ?? "");
  const [isActive, setIsActive] = useState(channel.is_active);
  const [notes, setNotes] = useState(
    typeof channel.settings?.notes === "string" ? channel.settings.notes : ""
  );
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleSave() {
    setFeedback(null);
    startTransition(async () => {
      const res = await updateSocialChannelAction({
        id: channel.id,
        name,
        handle_or_identifier: identifier,
        is_active: isActive,
        notes,
      });
      setFeedback({ ok: res.ok, message: res.message });
    });
  }

  return (
    <Card>
      <CardHeader className="flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>{channel.name}</CardTitle>
            <Badge tone="warning">
              {channel.connection_status === "connected"
                ? "Conectado"
                : "Não conectado (Fase 2)"}
            </Badge>
            <Badge tone={isActive ? "success" : "neutral"}>
              {isActive ? "Habilitado" : "Desabilitado"}
            </Badge>
          </div>
          <CardDescription className="mt-1">
            {capability.formatLabel} · Provedor: {capability.authProviderLabel}
          </CardDescription>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {feedback ? (
          <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
        ) : null}

        <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs text-slate-600">
          <p className="font-medium text-slate-800">{capability.phase1Mode}</p>
          <p className="mt-1 leading-relaxed">{capability.futureIntegrationNote}</p>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            {capability.complianceNote}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5">Nome interno do canal</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label className="mb-1.5">
              {channel.platform === "instagram"
                ? "@perfil Instagram Business"
                : "Número / Identificador do grupo ou conta"}
            </Label>
            <Input
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={
                channel.platform === "instagram" ? "@seu_perfil" : "Ex.: Grupo VIP Ofertas"
              }
            />
          </div>
        </div>

        <div>
          <Label className="mb-1.5">Observações operacionais</Label>
          <Textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Horários preferenciais, diretrizes de linguagem ou observações do canal..."
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Canal disponível para fila de aprovação e calendário
          </label>
          <Button type="button" size="sm" onClick={handleSave} disabled={isPending}>
            <Save className="h-3.5 w-3.5" />
            {isPending ? "Salvando..." : "Salvar configuração"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function ChannelsManager({
  channels,
  metaEnvReady,
  whatsappEnvReady,
}: {
  channels: SocialChannel[];
  metaEnvReady: boolean;
  whatsappEnvReady: boolean;
}) {
  const instagramChannels = channels.filter((c) => c.platform === "instagram");
  const whatsappChannels = channels.filter((c) => c.platform === "whatsapp");

  return (
    <div className="space-y-8">
      <Alert tone="info" title="Sem simulações ou automações não oficiais">
        Na Fase 1, os canais estão estruturados com suas políticas e modelos oficiais. Nenhuma
        integração externa é simulada como conectada e nenhuma automação não oficial do WhatsApp é
        utilizada.
      </Alert>

      {/* Instagram */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Radio className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Instagram Business</h2>
              <p className="text-xs text-slate-500">
                Feed, Stories e preparação para autenticação oficial via Meta Graph API
              </p>
            </div>
          </div>
          <Badge tone={metaEnvReady ? "info" : "neutral"}>
            {metaEnvReady
              ? "Variáveis META_APP_* presentes no backend"
              : "Credenciais Meta API pendentes (Fase 2)"}
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {instagramChannels.map((channel) => (
            <ChannelCard key={channel.id} channel={channel} />
          ))}
        </div>
      </section>

      {/* WhatsApp */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-700 text-white">
              <MessageCircle className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">WhatsApp Business</h2>
              <p className="text-xs text-slate-500">
                Compartilhamento assistido de Status e Grupos + preparação para API oficial de
                mensagens individuais autorizadas
              </p>
            </div>
          </div>
          <Badge tone={whatsappEnvReady ? "info" : "neutral"}>
            {whatsappEnvReady
              ? "Variáveis WHATSAPP_CLOUD_API_* presentes no backend"
              : "Credenciais Cloud API pendentes (Fase 2)"}
          </Badge>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {whatsappChannels.map((channel) => (
            <ChannelCard key={channel.id} channel={channel} />
          ))}
        </div>
      </section>
    </div>
  );
}
