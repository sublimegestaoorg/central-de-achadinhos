import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { dispatchWorkflowEvent } from "@/lib/agents/workflow-engine.server";

const triggerSchema = z.object({
  eventType: z.enum([
    "price_drop",
    "high_score_offer",
    "publication_error",
    "top_product_performance",
    "coupon_expired",
    "integration_disconnected",
  ]),
  entityId: z.string().max(120).optional().nullable(),
  payload: z.record(z.string(), z.unknown()).default({}),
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

  const parsed = triggerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Evento inválido." },
      { status: 400 }
    );
  }

  const result = await dispatchWorkflowEvent(supabase, {
    userId: user.id,
    eventType: parsed.data.eventType,
    entityId: parsed.data.entityId ?? null,
    payload: parsed.data.payload,
  });

  return NextResponse.json(result);
}
