"use client";
// One small-multiple per metric: a single-series line over time with the
// latest value as the headline. Single series → no legend, one ink (the
// foreground token), a crosshair + tooltip on hover, and a sr-only table so
// the numbers are never chart-only.

import { useMemo, useRef, useState } from "react";
import type { OwnerMetricPoint } from "@/lib/types";
import { useTranslation } from "@/lib/i18n";

const W = 320;
const H = 96;
const PAD = { top: 8, right: 8, bottom: 18, left: 8 };

function fmt(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 10_000) return `${(v / 1_000).toFixed(1)}k`;
  if (Number.isInteger(v)) return v.toLocaleString();
  return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

export function MetricChart({
  name,
  points,
}: {
  name: string;
  points: OwnerMetricPoint[];
}) {
  const { t } = useTranslation("owners");
  const sorted = useMemo(
    () => [...points].sort((a, b) => a.ts - b.ts),
    [points],
  );
  const [hover, setHover] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const last = sorted[sorted.length - 1];
  const first = sorted[0];
  const delta = last && first && sorted.length > 1 ? last.value - first.value : null;

  const geo = useMemo(() => {
    if (sorted.length === 0) return null;
    const t0 = sorted[0].ts;
    const t1 = sorted[sorted.length - 1].ts;
    const vals = sorted.map((p) => p.value);
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    if (lo === hi) {
      lo -= 1;
      hi += 1;
    }
    const x = (ts: number) =>
      t1 === t0
        ? (PAD.left + W - PAD.right) / 2
        : PAD.left + ((ts - t0) / (t1 - t0)) * (W - PAD.left - PAD.right);
    const y = (v: number) =>
      PAD.top + (1 - (v - lo) / (hi - lo)) * (H - PAD.top - PAD.bottom);
    const xy = sorted.map((p) => [x(p.ts), y(p.value)] as const);
    const d = xy.map(([px, py], i) => `${i ? "L" : "M"}${px},${py}`).join(" ");
    return { xy, d };
  }, [sorted]);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!geo || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    let best = 0;
    let bestD = Infinity;
    geo.xy.forEach(([x], i) => {
      const d = Math.abs(x - px);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    setHover(best);
  }

  const hp = hover != null && geo ? geo.xy[hover] : null;
  const hv = hover != null ? sorted[hover] : null;

  return (
    <figure className="tactile-card min-w-0 rounded-lg border-border bg-card px-3.5 pb-2 pt-3">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="truncate font-mono text-2xs text-muted-foreground">
          {name}
        </span>
        {delta != null && (
          <span className="shrink-0 text-2xs tabular-nums text-muted-foreground">
            {delta > 0 ? "+" : ""}
            {fmt(delta)} {t("metrics.sinceFirst")}
          </span>
        )}
      </figcaption>
      <div className="mt-1 text-xl font-semibold tracking-tight tabular-nums text-foreground">
        {last ? fmt(last.value) : "—"}
      </div>
      {geo && sorted.length > 1 ? (
        <div className="relative">
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="h-24 w-full overflow-visible text-foreground"
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            role="img"
            aria-label={t("metrics.chartLabel", { name })}
          >
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={H - PAD.bottom}
              y2={H - PAD.bottom}
              className="stroke-border"
              strokeWidth={1}
            />
            <path
              d={geo.d}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            {hp && (
              <>
                <line
                  x1={hp[0]}
                  x2={hp[0]}
                  y1={PAD.top}
                  y2={H - PAD.bottom}
                  className="stroke-muted-foreground/50"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  cx={hp[0]}
                  cy={hp[1]}
                  r={4}
                  fill="currentColor"
                  className="stroke-card"
                  strokeWidth={2}
                />
              </>
            )}
            <text
              x={PAD.left}
              y={H - 4}
              className="fill-muted-foreground text-[10px]"
            >
              {fmtDate(sorted[0].ts)}
            </text>
            <text
              x={W - PAD.right}
              y={H - 4}
              textAnchor="end"
              className="fill-muted-foreground text-[10px]"
            >
              {fmtDate(sorted[sorted.length - 1].ts)}
            </text>
          </svg>
          {hp && hv && (
            <div
              className="pointer-events-none absolute -top-1 z-10 -translate-x-1/2 -translate-y-full rounded-md border border-border bg-popover px-2 py-1 text-xs shadow-sm"
              style={{ left: `${(hp[0] / W) * 100}%` }}
            >
              <span className="font-medium tabular-nums text-popover-foreground">
                {fmt(hv.value)}
              </span>
              <span className="ml-1.5 text-muted-foreground">
                {new Date(hv.ts).toLocaleString([], {
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          )}
        </div>
      ) : (
        <p className="py-3 text-xs text-muted-foreground">
          {t("metrics.onePoint")}
        </p>
      )}
      <table className="sr-only">
        <caption>{name}</caption>
        <tbody>
          {sorted.map((p) => (
            <tr key={`${p.ts}-${p.value}`}>
              <td>{new Date(p.ts).toISOString()}</td>
              <td>{p.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
