import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runScheduledRoutines } from "@/lib/agents/workflow-engine.server";

async function handleRun(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization") ?? "";

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    const res = await runScheduledRoutines({ isManual: false });
    return NextResponse.json(res, { status: res.ok ? 200 : 500 });
  }

  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      let scheduleId: string | undefined;
      try {
        const body = (await request.json()) as { scheduleId?: string };
        scheduleId = body.scheduleId;
      } catch {
        // Sem body obrigatório
      }

      const res = await runScheduledRoutines({
        userId: user.id,
        scheduleId,
        isManual: true,
        supabaseOverride: supabase,
      });
      return NextResponse.json(res, { status: res.ok ? 200 : 500 });
    }
  }

  return NextResponse.json(
    { ok: false, message: "Não autorizado para executar rotinas dos agentes." },
    { status: 401 }
  );
}

export async function GET(request: NextRequest) {
  return handleRun(request);
}

export async function POST(request: NextRequest) {
  return handleRun(request);
}
