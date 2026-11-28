/**
 * Exportação RFC-4180 CSV com BOM UTF-8 (abre corretamente acentos no Excel PT-BR).
 */
export function buildCsvString(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  const escapeCell = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return "";
    const str = String(val);
    if (/[",\n\r;]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ];
  return `\uFEFF${lines.join("\r\n")}`;
}

function sanitizePdfAscii(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

/**
 * Gera um documento PDF 1.4 válido em memória (sem dependências nativas) com resumo
 * executivo, linhas de tabela e rodapé de limitações/conformidade.
 */
export function buildExecutivePdfBuffer(params: {
  title: string;
  subtitle: string;
  generatedAt: string;
  summaryLines: string[];
  tableHeaders: string[];
  tableRows: Array<Array<string | number>>;
  footnote: string;
}): Buffer {
  const lines: Array<{ text: string; size: number; bold?: boolean }> = [
    { text: params.title, size: 16, bold: true },
    { text: params.subtitle, size: 10 },
    { text: `Gerado em: ${params.generatedAt}`, size: 9 },
    { text: "--------------------------------------------------------------------------------", size: 9 },
    { text: "RESUMO EXECUTIVO", size: 11, bold: true },
    ...params.summaryLines.map((l) => ({ text: l, size: 9 })),
    { text: "--------------------------------------------------------------------------------", size: 9 },
    { text: params.tableHeaders.join(" | "), size: 9, bold: true },
    ...params.tableRows.slice(0, 32).map((row) => ({
      text: row.map((c) => String(c)).join(" | ").slice(0, 95),
      size: 8,
    })),
    { text: "--------------------------------------------------------------------------------", size: 9 },
    { text: params.footnote.slice(0, 100), size: 8 },
  ];

  const streamOps: string[] = ["BT"];
  let y = 790;
  for (const line of lines) {
    if (y < 48) break;
    const font = line.bold ? "/F2" : "/F1";
    streamOps.push(`${font} ${line.size} Tf`);
    streamOps.push(`1 0 0 1 42 ${y} Tm`);
    streamOps.push(`(${sanitizePdfAscii(line.text)}) Tj`);
    y -= line.size + 6;
  }
  streamOps.push("ET");

  const streamContent = streamOps.join("\n");
  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "utf8")} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return Buffer.from(pdf, "utf8");
}
