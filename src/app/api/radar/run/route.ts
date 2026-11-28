import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { runRadarScan } from "@/lib/radar/engine.server";

async function handleRun(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = request.headers.get("authorization") ?? "";

  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
    const res = await runRadarScan({ executionType: "scheduled_scan" });
    return NextResponse.json(res, { status: res.ok ? 200 : 500 });
  }

  const supabase = await createSupabaseServerClient();
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      let keywordId: string | undefined;
      try {
        const body = (await request.json()) as { keywordId?: string };
        keywordId = body.keywordId;
      } catch {
        // Sem body opcional
      }
      const res = await runRadarScan({
        userId: user.id,
        executionType: "manual_scan",
        keywordId,
      });
      return NextResponse.json(res, { status: res.ok ? 200 : 500 });
    }
  }

  return NextResponse.json(
    { ok: false, message: "Não autorizado para executar varredura do Radar." },
    { status: 401 }
  );
}

export async function GET(request: NextRequest) {
  return handleRun(request);
}

export async function POST(request: NextRequest) {
  return handleRun(request);
}
