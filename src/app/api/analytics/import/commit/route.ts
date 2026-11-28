import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ParsedAffiliateRow } from "@/lib/analytics/report-parser";

const commitSchema = z.object({
  marketplace_id: z.string().uuid(),
  file_name: z.string().min(1),
  file_format: z.enum(["csv", "xlsx"]),
  storage_file_path: z.string().nullable().optional(),
  column_mapping: z.record(z.string().optional()).default({}),
  rows: z.array(z.any()).min(1).max(500),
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

  const parsed = commitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Payload de importação inválido." }, { status: 400 });
  }

  const input = parsed.data;
  const rows = input.rows as Array<ParsedAffiliateRow & { isDuplicate?: boolean }>;
  const dataOrigin = input.file_format === "csv" ? "csv_import" : "xlsx_import";

  const { data: importRow, error: impErr } = await supabase
    .from("report_imports")
    .insert({
      user_id: user.id,
      marketplace_id: input.marketplace_id,
      file_name: input.file_name,
      file_format: input.file_format,
      storage_file_path: input.storage_file_path ?? null,
      column_mapping: input.column_mapping,
      total_rows: rows.length,
      status: "completed",
    })
    .select("id")
    .single();

  if (impErr || !importRow) {
    return NextResponse.json({ ok: false, message: "Erro ao registrar histórico da importação." }, { status: 500 });
  }

  let importedRows = 0;
  let duplicateRows = 0;
  let invalidRows = 0;

  for (const row of rows) {
    if (!row.valid || !row.saleDateIso) {
      invalidRows += 1;
      await supabase.from("report_import_items").insert({
        user_id: user.id,
        report_import_id: importRow.id,
        row_index: row.rowIndex,
        row_fingerprint: row.rowFingerprint,
        status: "invalid",
        validation_error: row.validationError,
        raw_payload: row.rawPayload ?? {},
      });
      continue;
    }

    if (row.isDuplicate) {
      duplicateRows += 1;
      await supabase.from("report_import_items").insert({
        user_id: user.id,
        report_import_id: importRow.id,
        row_index: row.rowIndex,
        row_fingerprint: row.rowFingerprint,
        status: "duplicate",
        raw_payload: row.rawPayload ?? {},
      });
      continue;
    }

    // Não substitui registros anteriores: insere somente novos (unique constraint protege concorrência)
    const { data: sale, error: saleErr } = await supabase
      .from("affiliate_sales")
      .insert({
        user_id: user.id,
        marketplace_id: input.marketplace_id,
        report_import_id: importRow.id,
        external_order_id: row.externalOrderId,
        row_fingerprint: row.rowFingerprint,
        product_title_snapshot: row.productTitle,
        campaign_code: row.campaignCode,
        quantity: row.quantity,
        order_amount: row.orderAmount,
        sale_status: row.saleStatus,
        sale_date: row.saleDateIso,
        data_origin: dataOrigin,
        attribution_verified: true,
        raw_metadata: row.rawPayload ?? {},
      })
      .select("id")
      .single();

    if (saleErr) {
      if (saleErr.code === "23505") {
        duplicateRows += 1;
        await supabase.from("report_import_items").insert({
          user_id: user.id,
          report_import_id: importRow.id,
          row_index: row.rowIndex,
          row_fingerprint: row.rowFingerprint,
          status: "duplicate",
          raw_payload: row.rawPayload ?? {},
        });
        continue;
      }
      invalidRows += 1;
      continue;
    }

    const { data: comm } = await supabase
      .from("affiliate_commissions")
      .insert({
        user_id: user.id,
        marketplace_id: input.marketplace_id,
        affiliate_sale_id: sale.id,
        report_import_id: importRow.id,
        row_fingerprint: row.rowFingerprint,
        product_title_snapshot: row.productTitle,
        sale_amount: row.orderAmount,
        commission_amount: row.commissionAmount,
        status: row.commissionStatus,
        sale_date: row.saleDateIso,
        data_origin: dataOrigin,
      })
      .select("id")
      .single();

    await supabase.from("report_import_items").insert({
      user_id: user.id,
      report_import_id: importRow.id,
      row_index: row.rowIndex,
      row_fingerprint: row.rowFingerprint,
      status: "imported",
      created_sale_id: sale.id,
      created_commission_id: comm?.id ?? null,
      raw_payload: row.rawPayload ?? {},
    });

    importedRows += 1;
  }

  await supabase
    .from("report_imports")
    .update({
      imported_rows: importedRows,
      duplicate_rows: duplicateRows,
      invalid_rows: invalidRows,
    })
    .eq("id", importRow.id);

  return NextResponse.json({
    ok: true,
    importId: importRow.id,
    importedRows,
    duplicateRows,
    invalidRows,
    message: `Importação concluída: ${importedRows} registro(s) importado(s), ${duplicateRows} duplicado(s) ignorado(s) e ${invalidRows} inválido(s).`,
  });
}
