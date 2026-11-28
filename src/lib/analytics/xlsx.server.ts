import "server-only";
import ExcelJS from "exceljs";

export async function parseXlsxBuffer(buffer: Buffer): Promise<{
  headers: string[];
  rows: Array<Record<string, string>>;
}> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { headers: [], rows: [] };

  const headers: string[] = [];
  const rows: Array<Record<string, string>> = [];

  sheet.eachRow((row, rowNumber) => {
    const rawValues = (row.values as Array<unknown>).slice(1);
    const strValues = rawValues.map((val) => {
      if (val === null || val === undefined) return "";
      if (val instanceof Date) return val.toISOString();
      if (typeof val === "object" && "text" in (val as Record<string, unknown>)) {
        return String((val as { text?: unknown }).text ?? "");
      }
      return String(val).trim();
    });

    if (rowNumber === 1) {
      strValues.forEach((h, idx) => headers.push(h || `col_${idx + 1}`));
      return;
    }

    if (strValues.every((v) => v === "")) return;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = strValues[idx] ?? "";
    });
    rows.push(obj);
  });

  return { headers, rows };
}

export async function buildXlsxWorkbookBuffer(params: {
  sheets: Array<{
    name: string;
    headers: string[];
    rows: Array<Array<string | number | null>>;
  }>;
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Central de Achadinhos";
  workbook.created = new Date();

  for (const sheetDef of params.sheets) {
    const ws = workbook.addWorksheet(sheetDef.name.slice(0, 31));
    const headerRow = ws.addRow(sheetDef.headers);
    headerRow.font = { bold: true };
    for (const row of sheetDef.rows) {
      ws.addRow(row.map((v) => (v === null ? "" : v)));
    }
    ws.columns.forEach((col) => {
      col.width = 20;
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
