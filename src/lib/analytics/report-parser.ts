import crypto from "node:crypto";
import type { CommissionStatus, SaleStatus } from "@/types/analytics";

export interface ColumnMapping {
  external_order_id?: string;
  product_title?: string;
  sale_date?: string;
  order_amount?: string;
  commission_amount?: string;
  status?: string;
  quantity?: string;
  campaign_code?: string;
  clicks?: string;
}

export interface ParsedAffiliateRow {
  rowIndex: number;
  rowFingerprint: string;
  valid: boolean;
  validationError: string | null;
  externalOrderId: string | null;
  productTitle: string | null;
  saleDateIso: string | null;
  orderAmount: number;
  commissionAmount: number;
  quantity: number;
  campaignCode: string | null;
  saleStatus: SaleStatus;
  commissionStatus: CommissionStatus;
  rawPayload: Record<string, string>;
}

/**
 * Parser CSV RFC-4180 compatível com delimitador `,` ou `;` (padrão Excel PT-BR) e BOM UTF-8.
 */
export function parseCsvText(csvText: string): {
  headers: string[];
  rows: Array<Record<string, string>>;
} {
  const cleaned = csvText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = cleaned.split("\n").filter((line) => line.trim().length > 0);
  if (lines.length === 0) return { headers: [], rows: [] };

  const headerLine = lines[0]!;
  const semicolonCount = (headerLine.match(/;/g) ?? []).length;
  const commaCount = (headerLine.match(/,/g) ?? []).length;
  const delimiter = semicolonCount > commaCount ? ";" : ",";

  const parseLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        cells.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const headers = parseLine(headerLine).map((h, idx) => h || `col_${idx + 1}`);
  const rows: Array<Record<string, string>> = [];

  for (let r = 1; r < lines.length; r++) {
    const values = parseLine(lines[r]!);
    if (values.every((v) => v === "")) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = values[idx] ?? "";
    });
    rows.push(obj);
  }

  return { headers, rows };
}

export function detectMarketplaceFromHeaders(
  headers: string[]
): "mercadolivre" | "shopee" | "amazon" | null {
  const joined = headers.join(" ").toLowerCase();
  if (joined.includes("asin") || joined.includes("shipped") || joined.includes("ad fees")) {
    return "amazon";
  }
  if (joined.includes("sub_id") || joined.includes("shopee") || joined.includes("conversion id")) {
    return "shopee";
  }
  if (joined.includes("mlb") || joined.includes("anuncio") || joined.includes("anúncio") || joined.includes("mercado")) {
    return "mercadolivre";
  }
  return null;
}

export function autoDetectColumnMapping(headers: string[]): ColumnMapping {
  const findCol = (patterns: RegExp[]): string | undefined =>
    headers.find((h) => patterns.some((rx) => rx.test(h.toLowerCase())));

  return {
    external_order_id: findCol([/order.?id/, /pedido/, /conversion.?id/, /^id$/]),
    product_title: findCol([/product|produto|item|title|título|anuncio|anúncio|name/]),
    sale_date: findCol([/date|data|time|created|shipped/]),
    order_amount: findCol([/order.?amount|valor.?venda|revenue|sale|price|preço|total/]),
    commission_amount: findCol([/commission|comiss|ad.?fees|ganho|earnings|payout/]),
    status: findCol([/status|situa|state|estado/]),
    quantity: findCol([/qty|quant|items|unidades/]),
    campaign_code: findCol([/sub.?id|campaign|campanha|tag|utm|tracking/]),
  };
}

export function parseMonetaryValue(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;

  let str = String(raw).replace(/[R$\s\u00A0]/g, "").trim();
  if (!str) return null;

  // Formato brasileiro: 1.234,56 -> 1234.56
  if (str.includes(",") && str.includes(".")) {
    if (str.lastIndexOf(",") > str.lastIndexOf(".")) {
      str = str.replace(/\./g, "").replace(",", ".");
    } else {
      str = str.replace(/,/g, "");
    }
  } else if (str.includes(",")) {
    str = str.replace(",", ".");
  }

  const parsed = Number(str);
  return Number.isFinite(parsed) && parsed >= 0 ? Number(parsed.toFixed(2)) : null;
}

export function parseReportDateToIso(raw: string | null | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  const s = raw.trim();

  // Formato DD/MM/YYYY ou DD/MM/YYYY HH:mm
  const brMatch = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}))?/);
  if (brMatch && brMatch[1] && brMatch[2] && brMatch[3]) {
    const hh = brMatch[4] ?? "12";
    const mm = brMatch[5] ?? "00";
    const dt = new Date(`${brMatch[3]}-${brMatch[2]}-${brMatch[1]}T${hh}:${mm}:00-03:00`);
    return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
  }

  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function normalizeStatuses(rawStatus: string): {
  saleStatus: SaleStatus;
  commissionStatus: CommissionStatus;
} {
  const lower = rawStatus.toLowerCase();
  if (/cancel|estorn|refund|invalid|reject|devolv/.test(lower)) {
    return { saleStatus: "cancelled", commissionStatus: "cancelled" };
  }
  if (/paid|pago|pagament/.test(lower)) {
    return { saleStatus: "approved", commissionStatus: "paid" };
  }
  if (/approv|aprov|confirm|completed|shipped|entreg/.test(lower)) {
    return { saleStatus: "approved", commissionStatus: "approved" };
  }
  if (/estimat|estimad/.test(lower)) {
    return { saleStatus: "pending", commissionStatus: "estimated" };
  }
  return { saleStatus: "pending", commissionStatus: "pending" };
}

export function computeReportRowFingerprint(params: {
  marketplaceSlug: string;
  externalOrderId: string | null;
  saleDateIso: string | null;
  productTitle: string | null;
  orderAmount: number;
  commissionAmount: number;
}): string {
  const base = JSON.stringify({
    mkt: params.marketplaceSlug,
    order: params.externalOrderId?.trim().toUpperCase() || null,
    date: params.saleDateIso?.slice(0, 10) || null,
    product: params.productTitle?.trim().toLowerCase().slice(0, 80) || null,
    amount: params.orderAmount,
    comm: params.commissionAmount,
  });
  return crypto.createHash("sha256").update(base, "utf8").digest("hex");
}

export function normalizeImportedRows(params: {
  marketplaceSlug: string;
  rows: Array<Record<string, string>>;
  mapping: ColumnMapping;
}): ParsedAffiliateRow[] {
  return params.rows.map((raw, idx) => {
    const getVal = (col?: string) => (col ? (raw[col] ?? "").trim() : "");

    const externalOrderId = getVal(params.mapping.external_order_id) || null;
    const productTitle = getVal(params.mapping.product_title) || null;
    const saleDateIso = parseReportDateToIso(getVal(params.mapping.sale_date));
    const parsedOrder = parseMonetaryValue(getVal(params.mapping.order_amount));
    const parsedComm = parseMonetaryValue(getVal(params.mapping.commission_amount));
    const qtyRaw = Number(getVal(params.mapping.quantity) || "1");
    const quantity = Number.isFinite(qtyRaw) && qtyRaw >= 1 ? Math.floor(qtyRaw) : 1;
    const campaignCode = getVal(params.mapping.campaign_code) || null;
    const { saleStatus, commissionStatus } = normalizeStatuses(getVal(params.mapping.status));

    const errors: string[] = [];
    if (!saleDateIso) errors.push("Data da venda inválida ou ausente");
    if (parsedOrder === null && parsedComm === null) {
      errors.push("Valor da venda e comissão ausentes ou inválidos");
    }

    const orderAmount = parsedOrder ?? 0;
    const commissionAmount = parsedComm ?? 0;

    const rowFingerprint = computeReportRowFingerprint({
      marketplaceSlug: params.marketplaceSlug,
      externalOrderId,
      saleDateIso,
      productTitle,
      orderAmount,
      commissionAmount,
    });

    return {
      rowIndex: idx + 1,
      rowFingerprint,
      valid: errors.length === 0,
      validationError: errors.length > 0 ? errors.join("; ") : null,
      externalOrderId,
      productTitle,
      saleDateIso,
      orderAmount,
      commissionAmount,
      quantity,
      campaignCode,
      saleStatus,
      commissionStatus,
      rawPayload: raw,
    };
  });
}
