"use client";

import { formatCurrency } from "@/lib/utils";
import { formatSaoPauloDateTime } from "@/lib/scheduler/timezone";
import type { PriceHistoryPoint } from "@/types/radar";

export function PriceHistoryChart({
  points,
  sourcePreviousPrice,
  currency = "BRL",
}: {
  points: PriceHistoryPoint[];
  sourcePreviousPrice: number | null;
  currency?: string;
}) {
  const sorted = [...points]
    .filter((p) => Number.isFinite(Number(p.current_price)) && Number(p.current_price) > 0)
    .sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());

  if (sorted.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-500">
        Nenhum ponto de preço observado pelo sistema ainda.
      </div>
    );
  }

  const prices = sorted.map((p) => Number(p.current_price));
  const minVal = Math.min(...prices);
  const maxVal = Math.max(...prices, sourcePreviousPrice ?? 0);
  const range = Math.max(1, maxVal - minVal);
  const width = 420;
  const height = 110;
  const padX = 16;
  const padY = 14;

  const coords = sorted.map((pt, idx) => {
    const x =
      sorted.length === 1
        ? width / 2
        : padX + (idx / (sorted.length - 1)) * (width - padX * 2);
    const y =
      height - padY - ((Number(pt.current_price) - minVal) / range) * (height - padY * 2);
    return { x, y, pt };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="font-semibold text-slate-700">
          Histórico observado pelo sistema ({sorted.length} coleta{sorted.length > 1 ? "s" : ""})
        </span>
        <span>
          Mín: <strong>{formatCurrency(minVal, currency)}</strong> · Máx:{" "}
          <strong>{formatCurrency(Math.max(...prices), currency)}</strong>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-28 w-full overflow-visible"
        role="img"
        aria-label="Gráfico de histórico de preços observado"
      >
        {sourcePreviousPrice && sourcePreviousPrice > minVal ? (
          <line
            x1={padX}
            x2={width - padX}
            y1={
              height -
              padY -
              ((sourcePreviousPrice - minVal) / range) * (height - padY * 2)
            }
            y2={
              height -
              padY -
              ((sourcePreviousPrice - minVal) / range) * (height - padY * 2)
            }
            stroke="#94a3b8"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        ) : null}

        {coords.length > 1 ? (
          <polyline
            fill="none"
            stroke="var(--brand-primary, #18181b)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        ) : null}

        {coords.map(({ x, y, pt }) => (
          <g key={pt.id}>
            <circle cx={x} cy={y} r="4" fill="var(--brand-primary, #18181b)">
              <title>
                {`${formatCurrency(Number(pt.current_price), currency)} em ${formatSaoPauloDateTime(
                  pt.recorded_at
                )}`}
              </title>
            </circle>
          </g>
        ))}
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
        <span>Início: {formatSaoPauloDateTime(sorted[0]?.recorded_at)}</span>
        {sourcePreviousPrice ? (
          <span>Linha tracejada: preço anterior informado pela fonte ({formatCurrency(sourcePreviousPrice, currency)})</span>
        ) : null}
        <span>Último: {formatSaoPauloDateTime(sorted[sorted.length - 1]?.recorded_at)}</span>
      </div>
    </div>
  );
}
