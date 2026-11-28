import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runCentralAssistantCoordinator } from "@/lib/agents/specialists.server";

const chatSchema = z.object({
  message: z.string().trim().min(2, "Digite uma solicitação válida.").max(1500),
  conversationId: z.string().uuid().optional().nullable(),
});

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ ok: false, error: "Supabase não configurado." }, { status: 500 });
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido." }, { status: 400 });
  }

  const parsed = chatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Entrada inválida." },
      { status: 400 }
    );
  }

  // Garantir que os 5 agentes, orçamento e rotinas existem
  await supabase.rpc("ensure_phase6_workspace");

  let conversationId = parsed.data.conversationId ?? null;
  if (!conversationId) {
    const title = parsed.data.message.slice(0, 70);
    const { data: conv } = await supabase
      .from("ai_conversations")
      .insert({
        user_id: user.id,
        title,
        last_agent_slug: "central_assistant",
      })
      .select("id")
      .single();
    conversationId = conv?.id ?? null;
  }

  if (conversationId) {
    await supabase.from("ai_messages").insert({
      user_id: user.id,
      conversation_id: conversationId,
      role: "user",
      agent_slug: null,
      content: parsed.data.message,
      structured_payload: {},
    });
  }

  const response = await runCentralAssistantCoordinator(supabase, {
    userId: user.id,
    message: parsed.data.message,
    conversationId,
    triggerSource: "chat",
  });

  if (conversationId) {
    await Promise.all([
      supabase.from("ai_messages").insert({
        user_id: user.id,
        conversation_id: conversationId,
        role: "assistant",
        agent_slug: response.routedAgents[0] ?? "central_assistant",
        content: response.answer,
        structured_payload: response as unknown as Record<string, unknown>,
      }),
      supabase
        .from("ai_conversations")
        .update({
          last_agent_slug: response.routedAgents[0] ?? "central_assistant",
          updated_at: new Date().toISOString(),
        })
        .eq("id", conversationId)
        .eq("user_id", user.id),
    ]);
  }

  return NextResponse.json({
    ok: true,
    conversationId,
    response,
  });
}
