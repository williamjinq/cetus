"use client";
// The one line every RSI chart draws: a single series in the accent color over
// a soft fall of the same light, with a dot where it ends. The drawing
// stretches to its box; dots and text are HTML, so they never stretch with it.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { OwnerMetricPoint } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt } from "./metric-format";

function day(ms: number): string {
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}

/** A place on the line between two readings: 2.5 is halfway from the third
 *  point to the fourth. */
export function valueAt(points: OwnerMetricPoint[], at: number): number {
  const i = Math.min(points.length - 1, Math.floor(at));
  const next = points[Math.min(points.length - 1, i + 1)];
  return points[i].value + (next.value - points[i].value) * (at - i);
}

export function TrendLine({
  points,
  at = points.length - 1,
  hover = false,
  className,
}: {
  /** Oldest first, at least two. */
  points: OwnerMetricPoint[];
  /** Draw up to here and leave the rest of the line faint. */
  at?: number;
  /** Read single points with the pointer. */
  hover?: boolean;
  /** Sets the height of the drawing. */
  className?: string;
}) {
  const id = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<number | null>(null);
  const xy = useMemo(() => {
    const values = points.map((p) => p.value);
    const lo = Math.min(...values);
    const span = Math.max(...values) - lo;
    const t0 = points[0].ts;
    const time = points[points.length - 1].ts - t0;
    return points.map(
      (p, i) =>
        [
          time ? ((p.ts - t0) / time) * 100 : (i / (points.length - 1)) * 100,
          span ? 94 - ((p.value - lo) / span) * 88 : 50,
        ] as const,
    );
  }, [points]);

  const i = Math.min(points.length - 1, Math.floor(at));
  const next = xy[Math.min(points.length - 1, i + 1)];
  const tip = [
    xy[i][0] + (next[0] - xy[i][0]) * (at - i),
    xy[i][1] + (next[1] - xy[i][1]) * (at - i),
  ] as const;
  const path = (list: readonly (readonly [number, number])[]) =>
    list.map(([x, y], k) => `${k ? "L" : "M"}${x},${y}`).join(" ");
  const drawn = [...xy.slice(0, i + 1), tip];
  const mark = over === null ? null : xy[over];

  function onMove(e: React.PointerEvent) {
    const box = boxRef.current?.getBoundingClientRect();
    if (!box) return;
    const x = ((e.clientX - box.left) / box.width) * 100;
    let best = 0;
    xy.forEach(([px], k) => {
      if (Math.abs(px - x) < Math.abs(xy[best][0] - x)) best = k;
    });
    setOver(best);
  }

  return (
    <div aria-hidden className="flex min-h-0 flex-col">
      <div
        ref={boxRef}
        className={cn("relative border-b border-border", className)}
        onPointerMove={hover ? onMove : undefined}
        onPointerLeave={hover ? () => setOver(null) : undefined}
      >
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible text-primary"
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity={0.22} />
              <stop offset="1" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>
          {at < points.length - 1 && (
            <path
              d={path(xy)}
              className="stroke-border"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          )}
          <path d={`${path(drawn)} L${tip[0]},100 L0,100 Z`} fill={`url(#${id})`} />
          <path
            d={path(drawn)}
            stroke="currentColor"
            strokeWidth={1.75}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {mark && (
          <span
            className="absolute inset-y-0 w-px bg-muted-foreground/40"
            style={{ left: `${mark[0]}%` }}
          />
        )}
        <span
          className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-4 ring-primary/20"
          style={{ left: `${(mark ?? tip)[0]}%`, top: `${(mark ?? tip)[1]}%` }}
        />
        {mark && over !== null && (
          <span
            className="pointer-events-none absolute -top-1 z-10 -translate-y-full whitespace-nowrap rounded-md border border-border bg-popover px-2 py-1 text-xs shadow-sm"
            // Slides from left- to right-aligned, so it stays inside the card.
            style={{ left: `${mark[0]}%`, translate: `-${mark[0]}% 0` }}
          >
            <span className="font-medium tabular-nums text-popover-foreground">
              {fmt(points[over].value)}
            </span>
            <span className="ml-1.5 text-muted-foreground">{day(points[over].ts)}</span>
          </span>
        )}
      </div>
      <div className="flex justify-between pt-1.5 text-2xs tabular-nums text-muted-foreground">
        <span>{day(points[0].ts)}</span>
        <span>{day(points[points.length - 1].ts)}</span>
      </div>
    </div>
  );
}

const GLIDE_MS = 600;

/** Follows a number smoothly, so a dot travels along its line. */
export function useGlide(target: number): number {
  const [now, setNow] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const from = current.current;
    if (from === target) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    let frame = 0;
    const tick = (time: number) => {
      const p = still ? 1 : Math.min(1, Math.max(0, (time - start) / GLIDE_MS));
      current.current = p === 1 ? target : from + (target - from) * (1 - (1 - p) ** 3);
      setNow(current.current);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return now;
}
