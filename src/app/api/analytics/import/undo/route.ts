import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const undoSchema = z.object({
  import_id: z.string().uuid(),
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

  const parsed = undoSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "ID de importação inválido." }, { status: 400 });
  }

  const importId = parsed.data.import_id;
  const { data: imp } = await supabase
    .from("report_imports")
    .select("id, status")
    .eq("id", importId)
    .eq("user_id", user.id)
    .single();

  if (!imp) {
    return NextResponse.json({ ok: false, message: "Importação não encontrada." }, { status: 404 });
  }
  if (imp.status === "undone") {
    return NextResponse.json({ ok: false, message: "Esta importação já foi desfeita." }, { status: 400 });
  }

  // Remove exclusivamente comissões e vendas originadas por este report_import_id
  await supabase
    .from("affiliate_commissions")
    .delete()
    .eq("user_id", user.id)
    .eq("report_import_id", importId);

  await supabase
    .from("affiliate_sales")
    .delete()
    .eq("user_id", user.id)
    .eq("report_import_id", importId);

  await supabase
    .from("report_import_items")
    .update({ status: "undone" })
    .eq("user_id", user.id)
    .eq("report_import_id", importId);

  await supabase
    .from("report_imports")
    .update({ status: "undone", undone_at: new Date().toISOString() })
    .eq("id", importId)
    .eq("user_id", user.id);

  return NextResponse.json({
    ok: true,
    message: "Importação desfeita com segurança. Registros anteriores foram preservados.",
  });
}
