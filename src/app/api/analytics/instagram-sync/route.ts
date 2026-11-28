import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { syncOfficialInstagramInsightsForUser } from "@/lib/social/instagram-insights.server";

export async function POST() {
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

  const result = await syncOfficialInstagramInsightsForUser(user.id);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
