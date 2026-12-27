"use client";
// One small-multiple per metric: the latest value as the headline over a
// single-series line. A sr-only table keeps the numbers from being chart-only.
import { useMemo } from "react";
import type { OwnerMetricPoint } from "@/lib/types";
import { useTranslation } from "@/lib/i18n";
import { fmt, signed } from "./metric-format";
import { TrendLine } from "./trend-line";

export function MetricChart({ name, points }: { name: string; points: OwnerMetricPoint[] }) {
  const { t } = useTranslation("owners");
  const sorted = useMemo(() => [...points].sort((a, b) => a.ts - b.ts), [points]);
  const last = sorted[sorted.length - 1];
  const many = sorted.length > 1;
  return (
    <figure className="tactile-card min-w-0 rounded-lg border-border bg-card px-4 pb-3 pt-3.5">
      <figcaption className="truncate text-xs text-muted-foreground" title={name}>
        {name}
      </figcaption>
      <div className="mt-0.5 flex items-baseline gap-2">
        <span className="text-xl font-semibold tracking-tight tabular-nums text-foreground">
          {last ? fmt(last.value) : "—"}
        </span>
        {many && (
          <span className="truncate text-2xs tabular-nums text-muted-foreground">
            {signed(last.value - sorted[0].value)} {t("metrics.sinceFirst")}
          </span>
        )}
      </div>
      {many ? (
        <div className="mt-3">
          <TrendLine points={sorted} hover className="h-16" />
        </div>
      ) : (
        <p className="py-3 text-xs text-muted-foreground">{t("metrics.onePoint")}</p>
      )}
      <MetricTable name={name} points={sorted} />
    </figure>
  );
}

export function MetricTable({ name, points }: { name: string; points: OwnerMetricPoint[] }) {
  return (
    <table className="sr-only">
      <caption>{name}</caption>
      <tbody>
        {points.map((p) => (
          <tr key={`${p.ts}-${p.value}`}>
            <td>{new Date(p.ts).toISOString()}</td>
            <td>{p.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
