"use client";
import { useEffect, useRef, useState } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { ZOOM_EVENT } from "@/hooks/use-zoom";

/**
 * Transient zoom indicator. Listens for the `cetus:zoom` event fired by
 * {@link useZoom} on ⌘+/⌘−/⌘0 and flashes the current level as a centered
 * percentage pill, then fades out after a beat.
 */
export function ZoomHud() {
  const [pct, setPct] = useState<number | null>(null);
  const [visible, setVisible] = useState(false);
  const [dir, setDir] = useState<"in" | "out">("in");
  const last = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onZoom(e: Event) {
      const z = (e as CustomEvent<number>).detail;
      if (last.current != null && z !== last.current)
        setDir(z < last.current ? "out" : "in");
      last.current = z;
      setPct(Math.round(z * 100));
      setVisible(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setVisible(false), 900);
    }
    window.addEventListener(ZOOM_EVENT, onZoom);
    return () => {
      window.removeEventListener(ZOOM_EVENT, onZoom);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  if (pct == null) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center">
      <div
        data-visible={visible}
        className={cn(
          // Quiet glass pill (one blurred layer, only while zooming).
          "flex items-center gap-1.5 rounded-full bg-popover/75 px-4 py-2 text-sm font-medium tabular-nums text-foreground shadow-popover ring-1 ring-(--edge-floating) glass-backdrop supports-[not(backdrop-filter:blur(1px))]:bg-popover [@media(prefers-reduced-transparency:reduce)]:bg-popover",
          "fade-layer transition-[opacity,scale] duration-200 ease-out data-[visible=false]:scale-95 motion-reduce:transition-opacity",
          visible ? "opacity-100" : "opacity-0",
        )}
      >
        {dir === "out" ? (
          <ZoomOut className="size-3.5 text-muted-foreground" aria-hidden />
        ) : (
          <ZoomIn className="size-3.5 text-muted-foreground" aria-hidden />
        )}
        {pct}%
      </div>
    </div>
  );
}
