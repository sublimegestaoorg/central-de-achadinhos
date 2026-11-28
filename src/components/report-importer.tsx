"use client";

import { useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { Download, FileSpreadsheet, Loader2, RotateCcw, Upload } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Select,
} from "@/components/ui/primitives";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import { formatCurrency } from "@/lib/utils";
import type { Marketplace } from "@/types/database";
import type { AnalyticsPeriodKey, ReportImportRow } from "@/types/analytics";
import type { ColumnMapping, ParsedAffiliateRow } from "@/lib/analytics/report-parser";

interface PreviewResponse {
  ok: boolean;
  message?: string;
  fileName?: string;
  fileFormat?: "csv" | "xlsx";
  storagePath?: string;
  marketplace?: { id: string; slug: string; name: string };
  headers?: string[];
  mapping?: ColumnMapping;
  summary?: {
    totalRows: number;
    validNewRows: number;
    duplicateRows: number;
    invalidRows: number;
  };
  rows?: Array<ParsedAffiliateRow & { isDuplicate: boolean }>;
}

const REPORT_TYPES = [
  { key: "daily", label: "Diário" },
  { key: "weekly", label: "Semanal" },
  { key: "monthly", label: "Mensal" },
  { key: "marketplace", label: "Por marketplace" },
  { key: "product", label: "Por produto" },
  { key: "channel", label: "Por canal" },
  { key: "campaign", label: "Por campanha" },
  { key: "financial", label: "Financeiro" },
];

export function ReportImporter({
  marketplaces,
  imports,
  periodKey,
  customStart,
  customEnd,
}: {
  marketplaces: Marketplace[];
  imports: ReportImportRow[];
  periodKey: AnalyticsPeriodKey;
  customStart: string;
  customEnd: string;
}) {
  const router = useRouter();
  const [selectedMktId, setSelectedMktId] = useState(marketplaces[0]?.id ?? "");
  const [fileObj, setFileObj] = useState<File | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [busy, setBusy] = useState<"preview" | "commit" | "undo" | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [exportType, setExportType] = useState("financial");

  const mktMap = new Map(marketplaces.map((m) => [m.id, m.name]));

  async function runPreview(file: File, customMap?: ColumnMapping) {
    setBusy("preview");
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (selectedMktId) formData.append("marketplace_id", selectedMktId);
      if (customMap && Object.keys(customMap).length > 0) {
        formData.append("column_mapping", JSON.stringify(customMap));
      }

      const res = await fetch("/api/analytics/import/preview", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as PreviewResponse;
      if (!data.ok) {
        setFeedback({ ok: false, message: data.message ?? "Erro ao ler arquivo." });
        setPreview(null);
        return;
      }
      setPreview(data);
      setMapping(data.mapping ?? {});
      if (data.marketplace?.id) setSelectedMktId(data.marketplace.id);
    } finally {
      setBusy(null);
    }
  }

  function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileObj(file);
    void runPreview(file);
  }

  async function handleCommitImport() {
    if (!preview?.rows || !preview.marketplace || !preview.fileName || !preview.fileFormat) return;
    setBusy("commit");
    setFeedback(null);
    try {
      const res = await fetch("/api/analytics/import/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketplace_id: preview.marketplace.id,
          file_name: preview.fileName,
          file_format: preview.fileFormat,
          storage_file_path: preview.storagePath ?? null,
          column_mapping: mapping,
          rows: preview.rows,
        }),
      });
      const data = (await res.json()) as { ok: boolean; message: string };
      setFeedback({ ok: data.ok, message: data.message });
      if (data.ok) {
        setPreview(null);
        setFileObj(null);
        router.refresh();
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleUndo(importId: string) {
    if (!window.confirm("Desfazer esta importação? Apenas os registros criados por ela serão removidos.")) {
      return;
    }
    setBusy("undo");
    setFeedback(null);
    try {
      const res = await fetch("/api/analytics/import/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ import_id: importId }),
      });
      const data = (await res.json()) as { ok: boolean; message: string };
      setFeedback({ ok: data.ok, message: data.message });
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  const buildExportUrl = (format: "csv" | "xlsx" | "pdf") => {
    const params = new URLSearchParams({
      type: exportType,
      format,
      period: periodKey,
    });
    if (periodKey === "custom" && customStart && customEnd) {
      params.set("start", customStart);
      params.set("end", customEnd);
    }
    return `/api/analytics/export?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      {/* Exportação CSV / XLSX / PDF */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Download className="h-4 w-4 text-slate-600" />
            <CardTitle>Exportação de relatórios (CSV, XLSX e PDF)</CardTitle>
          </div>
          <CardDescription>
            Exporte dados reais do período selecionado com resumo executivo e tabelas
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="sm:w-64">
            <Label className="mb-1">Tipo de relatório</Label>
            <Select value={exportType} onChange={(e) => setExportType(e.target.value)}>
              {REPORT_TYPES.map((rt) => (
                <option key={rt.key} value={rt.key}>
                  {rt.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            {(["csv", "xlsx", "pdf"] as const).map((fmt) => (
              <a
                key={fmt}
                href={buildExportUrl(fmt)}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-xs font-semibold uppercase text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                Exportar {fmt}
              </a>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Importador CSV / XLSX */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-slate-600" />
            <CardTitle>Importação e conciliação de relatórios de afiliados (CSV / XLSX)</CardTitle>
          </div>
          <CardDescription>
            Identifica marketplace, mapeia colunas, detecta duplicidades e preserva o arquivo
            original no Supabase Storage privado antes de importar.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5">Marketplace do relatório</Label>
              <Select
                value={selectedMktId}
                onChange={(e) => setSelectedMktId(e.target.value)}
              >
                {marketplaces.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label className="mb-1.5">Arquivo oficial (.csv ou .xlsx, até 15 MB)</Label>
              <input
                type="file"
                accept=".csv,.xlsx"
                onChange={handleFileSelect}
                disabled={busy !== null}
                className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-medium file:text-slate-800 hover:file:bg-slate-200"
              />
            </div>
          </div>

          {busy === "preview" ? (
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Validando arquivo, datas, valores e verificando duplicidades...
            </p>
          ) : null}

          {preview?.headers && preview.rows ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{preview.marketplace?.name}</Badge>
                  <Badge tone="success">Novos válidos: {preview.summary?.validNewRows ?? 0}</Badge>
                  <Badge tone="warning">Duplicados ignorados: {preview.summary?.duplicateRows ?? 0}</Badge>
                  <Badge tone="danger">Inválidos: {preview.summary?.invalidRows ?? 0}</Badge>
                </div>
                {fileObj ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => runPreview(fileObj, mapping)}
                  >
                    Reaplicar mapeamento
                  </Button>
                ) : null}
              </div>

              {/* Mapeamento ajustável de colunas */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
                {(
                  [
                    ["sale_date", "Data *"],
                    ["product_title", "Produto"],
                    ["order_amount", "Valor venda"],
                    ["commission_amount", "Comissão"],
                    ["status", "Situação"],
                    ["external_order_id", "ID Pedido"],
                  ] as const
                ).map(([field, label]) => (
                  <div key={field}>
                    <Label className="mb-1 text-[11px]">{label}</Label>
                    <Select
                      value={mapping[field] ?? ""}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field]: e.target.value || undefined,
                        }))
                      }
                      className="h-8 text-xs"
                    >
                      <option value="">(Não mapeada)</option>
                      {preview.headers!.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </Select>
                  </div>
                ))}
              </div>

              {/* Prévia das primeiras 8 linhas */}
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50 text-[11px] text-slate-500">
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">Data</th>
                      <th className="px-3 py-2">Produto</th>
                      <th className="px-3 py-2">Venda</th>
                      <th className="px-3 py-2">Comissão</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2">Validação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {preview.rows.slice(0, 8).map((r) => (
                      <tr key={r.rowIndex}>
                        <td className="px-3 py-2">{r.rowIndex}</td>
                        <td className="px-3 py-2">{r.saleDateIso?.slice(0, 10) ?? "—"}</td>
                        <td className="max-w-[180px] truncate px-3 py-2">
                          {r.productTitle ?? "—"}
                        </td>
                        <td className="px-3 py-2">{formatCurrency(r.orderAmount)}</td>
                        <td className="px-3 py-2 font-medium">
                          {formatCurrency(r.commissionAmount)}
                        </td>
                        <td className="px-3 py-2">{r.commissionStatus}</td>
                        <td className="px-3 py-2">
                          {!r.valid ? (
                            <Badge tone="danger">{r.validationError}</Badge>
                          ) : r.isDuplicate ? (
                            <Badge tone="warning">Duplicado</Badge>
                          ) : (
                            <Badge tone="success">Pronto</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setPreview(null)}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  disabled={busy === "commit" || (preview.summary?.validNewRows ?? 0) === 0}
                  onClick={handleCommitImport}
                >
                  <Upload className="h-4 w-4" />
                  {busy === "commit"
                    ? "Importando..."
                    : `Confirmar importação (${preview.summary?.validNewRows ?? 0} novo(s))`}
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Histórico de importações com opção de desfazer */}
      <Card>
        <CardHeader>
          <CardTitle>Histórico de importações</CardTitle>
          <CardDescription>
            Arquivos preservados com segurança e opção de desfazer sem afetar registros anteriores
          </CardDescription>
        </CardHeader>
        <CardContent>
          {imports.length === 0 ? (
            <p className="text-xs text-slate-500">Nenhuma importação realizada ainda.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-xs">
              {imports.map((imp) => (
                <li
                  key={imp.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{imp.file_name}</span>
                      <Badge tone="neutral">{mktMap.get(imp.marketplace_id) ?? "Marketplace"}</Badge>
                      <Badge
                        tone={
                          imp.status === "completed"
                            ? "success"
                            : imp.status === "undone"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {imp.status}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {imp.imported_rows} importado(s) · {imp.duplicate_rows} duplicado(s) ·{" "}
                      {imp.invalid_rows} inválido(s) · {formatSaoPauloDateTime(imp.imported_at)}
                    </p>
                  </div>
                  {imp.status === "completed" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy === "undo"}
                      onClick={() => handleUndo(imp.id)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Desfazer importação
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
