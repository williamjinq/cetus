import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * The cetus mark (three internally tangent rings), blown up huge and rendered
 * as faint single-line circles behind the new-chat empty state — the
 * Linear-style ambient backdrop.
 *
 * Ring geometry matches the app icon. Strokes use `currentColor` so they track
 * the theme (light/dark) through Tailwind's text color, and a radial CSS mask
 * fades the edges so it reads as ambient, not a logo.
 */
const RINGS = [
  { cx: 512.448, cy: 512.448, r: 324 },
  { cx: 462.817, cy: 596.187, r: 226.5 },
  { cx: 431.317, cy: 650.747, r: 163.5 },
] as const;

export function GlyphBackdrop({ className }: { className?: string }) {
  // Unique per instance so two mounted backdrops can't collide on the ids.
  const uid = useId();
  const gradId = `${uid}-grad`;
  return (
    <div
      aria-hidden
      className={cn(
        "glyph-backdrop pointer-events-none absolute inset-0 overflow-hidden select-none",
        className,
      )}
    >
      <svg
        viewBox="0 0 1024 1024"
        fill="none"
        className="absolute left-1/2 top-1/2 h-[96vmin] w-[96vmin] -translate-x-1/2 -translate-y-[52%] text-primary/[0.16] dark:text-primary/[0.22]"
        style={{
          maskImage:
            "radial-gradient(70% 70% at 50% 47%, #000 48%, transparent 86%)",
          WebkitMaskImage:
            "radial-gradient(70% 70% at 50% 47%, #000 48%, transparent 86%)",
        }}
      >
        <defs>
          {/* Top-bright → bottom-faint fade along the stroke, like a light cast
              from above. Stops use currentColor so the hue still tracks the
              theme; only the alpha varies down the glyph. */}
          <linearGradient
            id={gradId}
            x1="512"
            y1="188"
            x2="512"
            y2="837"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stopColor="currentColor" stopOpacity="1" />
            <stop offset="0.55" stopColor="currentColor" stopOpacity="0.62" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        {/* Scaled up so the outer ring spans roughly the same area as the
            previous glyph did. */}
        <g transform="translate(512 512) scale(1.26) translate(-512 -512)">
          {RINGS.map(({ cx, cy, r }) => (
            <circle
              key={r}
              cx={cx}
              cy={cy}
              r={r}
              stroke={`url(#${gradId})`}
              strokeWidth={1.6}
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
