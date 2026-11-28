import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sendWhatsAppCloudTemplateMessage } from "@/lib/social/whatsapp-cloud.server";
import { recordAuditLog } from "@/lib/supabase/workspace";

const cloudSendSchema = z.object({
  publication_job_id: z.string().uuid().nullable().optional(),
  recipient_phone: z.string().trim().min(10, "Informe DDI + DDD + número."),
  template_name: z.string().trim().min(2, "Informe o nome do template aprovado pela Meta."),
  language_code: z.string().trim().default("pt_BR"),
  body_parameters: z.array(z.string()).max(10).default([]),
  opt_in_confirmed: z.boolean(),
});

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, message: "Supabase não configurado." }, { status: 503 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, message: "Não autenticado." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido." }, { status: 400 });
  }

  const parsed = cloudSendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: parsed.error.issues[0]?.message ?? "Dados inválidos." },
      { status: 400 }
    );
  }

  const result = await sendWhatsAppCloudTemplateMessage({
    recipientPhoneE164: parsed.data.recipient_phone,
    templateName: parsed.data.template_name,
    languageCode: parsed.data.language_code,
    bodyParameters: parsed.data.body_parameters,
    optInConfirmed: parsed.data.opt_in_confirmed,
  });

  await recordAuditLog({
    userId: user.id,
    level: result.ok ? "audit" : "warning",
    eventType: result.ok ? "whatsapp_cloud_sent" : "whatsapp_cloud_failed",
    message: result.ok
      ? `Mensagem individual enviada via WhatsApp Cloud API (ID ${result.externalMessageId}).`
      : result.error ?? "Falha no envio WhatsApp Cloud API.",
    publicationJobId: parsed.data.publication_job_id ?? null,
    payload: { template: parsed.data.template_name },
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        notConfigured: Boolean(result.notConfigured),
        message: result.error ?? "Erro na WhatsApp Cloud API.",
      },
      { status: result.notConfigured ? 503 : 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    externalMessageId: result.externalMessageId,
    message: `Mensagem individual autorizada enviada (ID ${result.externalMessageId}).`,
  });
}
