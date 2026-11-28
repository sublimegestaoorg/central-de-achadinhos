import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { analyzeAffiliateLink } from "@/lib/marketplaces/link-analyzer";
import { lookupOfficialProduct } from "@/lib/marketplaces/official-lookup.server";
import { linkInspectSchema } from "@/lib/validations";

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

  const parsed = linkInspectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, message: parsed.error.issues[0]?.message ?? "URL inválida." },
      { status: 400 }
    );
  }

  const analyzed = analyzeAffiliateLink(parsed.data.url);
  if (!analyzed.valid || !analyzed.marketplaceSlug) {
    return NextResponse.json(
      {
        ok: false,
        message: analyzed.error ?? "Marketplace não suportado.",
        analyzed,
      },
      { status: 422 }
    );
  }

  // Busca marketplace do usuário + regras de conformidade ativas
  const { data: marketplace } = await supabase
    .from("marketplaces")
    .select("id, slug, name, code, adapter_key, is_active")
    .eq("user_id", user.id)
    .eq("slug", analyzed.marketplaceSlug)
    .maybeSingle();

  const rulesPromise = marketplace
    ? supabase
        .from("compliance_rules")
        .select("id, rule_code, title, description, severity")
        .eq("user_id", user.id)
        .eq("marketplace_id", marketplace.id)
        .eq("is_active", true)
    : Promise.resolve({ data: [] });

  // Verifica duplicidade existente no banco por canonical_key ou external_product_id ou original_url
  let duplicateProduct: {
    id: string;
    title: string;
    promo_price: number | null;
    original_price: number | null;
    status: string;
    updated_at: string;
    contents_count: number;
  } | null = null;

  if (analyzed.canonicalKey) {
    const { data: byCanonical } = await supabase
      .from("products")
      .select("id, title, promo_price, original_price, status, updated_at")
      .eq("user_id", user.id)
      .eq("canonical_key", analyzed.canonicalKey)
      .maybeSingle();

    let found = byCanonical;

    if (!found && analyzed.externalProductId && marketplace) {
      const { data: byExt } = await supabase
        .from("products")
        .select("id, title, promo_price, original_price, status, updated_at")
        .eq("user_id", user.id)
        .eq("marketplace_id", marketplace.id)
        .eq("external_product_id", analyzed.externalProductId)
        .maybeSingle();
      found = byExt;
    }

    if (found) {
      const { count } = await supabase
        .from("product_contents")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("product_id", found.id);

      duplicateProduct = {
        ...found,
        contents_count: count ?? 0,
      };
    }
  }

  const [rulesRes, officialLookup] = await Promise.all([
    rulesPromise,
    lookupOfficialProduct(analyzed),
  ]);

  return NextResponse.json({
    ok: true,
    analyzed,
    marketplace,
    complianceRules: rulesRes.data ?? [],
    duplicateProduct,
    officialLookup,
  });
}
