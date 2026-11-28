import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  generateFullContentPack,
  regenerateSingleContentField,
} from "@/lib/ai/gemini.server";
import { aiGenerateRequestSchema } from "@/lib/validations";
import type { AiContentFieldKey } from "@/types/database";

export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json(
      { ok: false, message: "Supabase não configurado no servidor." },
      { status: 503 }
    );
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ ok: false, message: "Não autenticado." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "JSON inválido." }, { status: 400 });
  }

  const parsed = aiGenerateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Dados inválidos para geração com IA.",
      },
      { status: 400 }
    );
  }

  const input = parsed.data;
  if (input.mode === "field" && !input.field) {
    return NextResponse.json(
      { ok: false, message: "Informe qual campo deseja gerar novamente." },
      { status: 400 }
    );
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("profile_name, instagram_handle")
    .eq("id", user.id)
    .maybeSingle();

  const promptContext = {
    ...input.product,
    profileName: profile?.profile_name ?? "Central de Achadinhos",
    instagramHandle: profile?.instagram_handle ?? null,
  };

  if (input.mode === "all") {
    const result = await generateFullContentPack(promptContext);

    await supabase.from("ai_usage_logs").insert({
      user_id: user.id,
      product_id: input.product_id ?? null,
      product_content_id: input.product_content_id ?? null,
      provider: "gemini",
      model: result.model,
      operation: "generate_all",
      input_tokens: result.inputTokens,
      output_tokens: result.outputTokens,
      estimated_cost_usd: result.estimatedCostUsd,
      status: result.ok ? "success" : result.notConfigured ? "not_configured" : "error",
      error_message: result.error ?? null,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          notConfigured: Boolean(result.notConfigured),
          message: result.error ?? "Falha ao gerar conteúdos com IA.",
        },
        { status: result.notConfigured ? 503 : 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      model: result.model,
      usage: {
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        estimatedCostUsd: result.estimatedCostUsd,
      },
      content: result.data,
    });
  }

  const fieldKey = input.field as AiContentFieldKey;
  const result = await regenerateSingleContentField({
    ctx: promptContext,
    field: fieldKey,
    currentText: input.current_text,
    customInstruction: input.custom_instruction,
  });

  await supabase.from("ai_usage_logs").insert({
    user_id: user.id,
    product_id: input.product_id ?? null,
    product_content_id: input.product_content_id ?? null,
    provider: "gemini",
    model: result.model,
    operation: `regenerate_field:${fieldKey}`,
    input_tokens: result.inputTokens,
    output_tokens: result.outputTokens,
    estimated_cost_usd: result.estimatedCostUsd,
    status: result.ok ? "success" : result.notConfigured ? "not_configured" : "error",
    error_message: result.error ?? null,
  });

  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        notConfigured: Boolean(result.notConfigured),
        message: result.error ?? "Falha ao regenerar campo com IA.",
      },
      { status: result.notConfigured ? 503 : 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    model: result.model,
    field: fieldKey,
    value: result.data?.value ?? "",
    usage: {
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      estimatedCostUsd: result.estimatedCostUsd,
    },
  });
}
