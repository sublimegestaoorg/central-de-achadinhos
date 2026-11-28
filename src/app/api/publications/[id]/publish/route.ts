import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { executePublicationJobById } from "@/lib/scheduler/engine.server";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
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

  const result = await executePublicationJobById({
    userId: user.id,
    publicationJobId: id,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        message: result.error ?? "Não foi possível publicar.",
        requiresAssistedAction: Boolean(result.requiresAssistedAction),
        blockingIssues: result.blockingIssues ?? [],
      },
      { status: result.requiresAssistedAction ? 422 : 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    alreadyPublished: Boolean(result.alreadyPublished),
    externalPostId: result.externalPostId,
    message: result.alreadyPublished
      ? "Esta publicação já havia sido concluída anteriormente (proteção contra duplicidade)."
      : `Publicação concluída com confirmação oficial (ID ${result.externalPostId}).`,
  });
}
