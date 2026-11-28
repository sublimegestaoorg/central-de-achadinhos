import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { processDueScheduledPublications } from "@/lib/scheduler/engine.server";

async function handleProcess(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization") ?? "";

  // 1. Execução automatizada via Cron com Bearer CRON_SECRET
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    const result = await processDueScheduledPublications();
    return NextResponse.json(result, { status: result.ok ? 200 : 500 });
  }

  // 2. Execução manual autenticada pelo próprio proprietário (processa apenas sua fila)
  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const result = await processDueScheduledPublications(user.id);
      return NextResponse.json(result, { status: result.ok ? 200 : 500 });
    }
  }

  return NextResponse.json(
    { ok: false, message: "Não autorizado para processar a fila de agendamentos." },
    { status: 401 }
  );
}

export async function GET(request: NextRequest) {
  return handleProcess(request);
}

export async function POST(request: NextRequest) {
  return handleProcess(request);
}
