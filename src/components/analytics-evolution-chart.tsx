"use client";

import { useState } from "react";
import { formatCurrency } from "@/lib/utils";
import type { TimeSeriesBucket } from "@/lib/analytics/metrics";

export function AnalyticsEvolutionChart({
  daily,
  weekly,
  monthly,
}: {
  daily: TimeSeriesBucket[];
  weekly: TimeSeriesBucket[];
  monthly: TimeSeriesBucket[];
}) {
  const [granularity, setGranularity] = useState<"daily" | "weekly" | "monthly">("daily");
  const [metric, setMetric] = useState<"commissionAmount" | "salesAmount" | "clicks">(
    "commissionAmount"
  );

  const series =
    granularity === "daily" ? daily : granularity === "weekly" ? weekly : monthly;

  const maxVal = Math.max(
    1,
    ...series.map((b) =>
      metric === "clicks"
        ? b.clicks
        : metric === "salesAmount"
          ? b.salesAmount
          : b.commissionAmount
    )
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs">
          {(
            [
              ["daily", "Diário"],
              ["weekly", "Semanal"],
              ["monthly", "Mensal"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setGranularity(k)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                granularity === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex gap-1 rounded-lg bg-slate-100 p-1 text-xs">
          {(
            [
              ["commissionAmount", "Comissões (R$)"],
              ["salesAmount", "Vendas (R$)"],
              ["clicks", "Cliques"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setMetric(k)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                metric === k ? "bg-white text-slate-900 shadow-sm" : "text-slate-600"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center text-xs text-slate-500">
          Ainda não há registros neste período para desenhar a evolução {granularity === "daily" ? "diária" : granularity === "weekly" ? "semanal" : "mensal"}.
          Importe um relatório CSV/XLSX ou registre lançamentos na aba Financeiro.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex h-44 min-w-[320px] items-end gap-2">
            {series.slice(-18).map((bucket) => {
              const val =
                metric === "clicks"
                  ? bucket.clicks
                  : metric === "salesAmount"
                    ? bucket.salesAmount
                    : bucket.commissionAmount;
              const pct = Math.max(4, Math.round((val / maxVal) * 100));
              const titleText =
                metric === "clicks"
                  ? `${bucket.label}: ${val} clique(s)`
                  : `${bucket.label}: ${formatCurrency(val)}`;
              return (
                <div
                  key={bucket.bucketKey}
                  className="flex flex-1 flex-col items-center justify-end gap-1.5"
                  title={titleText}
                >
                  <span className="text-[10px] font-medium text-slate-500">
                    {metric === "clicks" ? val : val > 0 ? Math.round(val) : ""}
                  </span>
                  <div
                    className="w-full max-w-[36px] rounded-t-md bg-brand-primary transition-all"
                    style={{ height: `${pct}%` }}
                  />
                  <span className="truncate text-[10px] text-slate-500">{bucket.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
