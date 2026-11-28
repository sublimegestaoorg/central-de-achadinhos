import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  autoDetectColumnMapping,
  detectMarketplaceFromHeaders,
  normalizeImportedRows,
  parseCsvText,
  type ColumnMapping,
} from "@/lib/analytics/report-parser";
import { parseXlsxBuffer } from "@/lib/analytics/xlsx.server";
import { sanitizeStorageFileName } from "@/lib/utils";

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

  const formData = await request.formData();
  const file = formData.get("file");
  const requestedMarketplaceId = String(formData.get("marketplace_id") ?? "").trim();
  const customMappingRaw = formData.get("column_mapping");

  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, message: "Envie um arquivo CSV ou XLSX." }, { status: 400 });
  }

  const lowerName = file.name.toLowerCase();
  const fileFormat: "csv" | "xlsx" | null = lowerName.endsWith(".csv")
    ? "csv"
    : lowerName.endsWith(".xlsx")
      ? "xlsx"
      : null;

  if (!fileFormat) {
    return NextResponse.json(
      { ok: false, message: "Formato não suportado. Envie apenas arquivos .csv ou .xlsx." },
      { status: 400 }
    );
  }

  if (file.size > 15 * 1024 * 1024) {
    return NextResponse.json(
      { ok: false, message: "Arquivo excede o limite de 15 MB." },
      { status: 400 }
    );
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  let parsedFile: { headers: string[]; rows: Array<Record<string, string>> };
  try {
    parsedFile =
      fileFormat === "csv"
        ? parseCsvText(buffer.toString("utf8"))
        : await parseXlsxBuffer(buffer);
  } catch {
    return NextResponse.json(
      { ok: false, message: "Não foi possível ler o arquivo enviado. Verifique se está íntegro." },
      { status: 400 }
    );
  }

  if (parsedFile.headers.length === 0 || parsedFile.rows.length === 0) {
    return NextResponse.json(
      { ok: false, message: "O arquivo não contém cabeçalho ou linhas de dados válidas." },
      { status: 400 }
    );
  }

  const { data: marketplaces } = await supabase
    .from("marketplaces")
    .select("id, slug, name")
    .eq("user_id", user.id);

  const detectedSlug = detectMarketplaceFromHeaders(parsedFile.headers);
  const chosenMkt =
    (marketplaces ?? []).find((m) => m.id === requestedMarketplaceId) ??
    (marketplaces ?? []).find((m) => m.slug === detectedSlug) ??
    marketplaces?.[0] ??
    null;

  if (!chosenMkt) {
    return NextResponse.json({ ok: false, message: "Marketplace não encontrado." }, { status: 404 });
  }

  let mapping: ColumnMapping = autoDetectColumnMapping(parsedFile.headers);
  if (typeof customMappingRaw === "string" && customMappingRaw.trim()) {
    try {
      mapping = { ...mapping, ...(JSON.parse(customMappingRaw) as ColumnMapping) };
    } catch {
      // Mantém auto-detecção
    }
  }

  // Preserva arquivo original no bucket privado affiliate-reports
  const storagePath = `${user.id}/imports/${Date.now()}-${sanitizeStorageFileName(file.name)}`;
  await supabase.storage.from("affiliate-reports").upload(storagePath, buffer, {
    contentType: file.type || (fileFormat === "csv" ? "text/csv" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    upsert: false,
  });

  const normalized = normalizeImportedRows({
    marketplaceSlug: chosenMkt.slug,
    rows: parsedFile.rows.slice(0, 500),
    mapping,
  });

  const fingerprints = normalized.map((r) => r.rowFingerprint);
  const { data: existingSales } = await supabase
    .from("affiliate_sales")
    .select("row_fingerprint")
    .eq("user_id", user.id)
    .eq("marketplace_id", chosenMkt.id)
    .in("row_fingerprint", fingerprints);

  const existingSet = new Set((existingSales ?? []).map((s) => s.row_fingerprint));
  const seenInFile = new Set<string>();

  const previewRows = normalized.map((row) => {
    const isDuplicate =
      existingSet.has(row.rowFingerprint) || seenInFile.has(row.rowFingerprint);
    seenInFile.add(row.rowFingerprint);
    return {
      ...row,
      isDuplicate,
    };
  });

  return NextResponse.json({
    ok: true,
    fileName: file.name,
    fileFormat,
    storagePath,
    marketplace: chosenMkt,
    detectedMarketplaceSlug: detectedSlug,
    headers: parsedFile.headers,
    mapping,
    summary: {
      totalRows: previewRows.length,
      validNewRows: previewRows.filter((r) => r.valid && !r.isDuplicate).length,
      duplicateRows: previewRows.filter((r) => r.isDuplicate).length,
      invalidRows: previewRows.filter((r) => !r.valid).length,
    },
    rows: previewRows,
  });
}
