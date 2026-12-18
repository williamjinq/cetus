"use client";
import { useState } from "react";
import { Eye, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";

interface Props {
  text: string;
  details?: unknown;
}

export function VisionCard({ text, details }: Props) {
  const { t } = useTranslation("chat");
  const [open, setOpen] = useState(false);
  const meta = isVisionDetails(details) ? details : { count: 1, model: "vision" };
  return (
    <div className="tactile-card w-full rounded-lg border-border/70 bg-muted/50 [--edge:1px] dark:bg-foreground/[0.04]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group/vision flex min-h-8 w-full items-center gap-2 rounded-lg px-3 py-1 text-left text-[13px] transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
      >
        <Eye className="size-3.5 shrink-0 text-muted-foreground/80" />
        <span className="shrink-0 text-muted-foreground group-hover/vision:text-foreground/80">{t("vision.title")}</span>
        <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground/80">
          {t(meta.count === 1 ? "vision.image" : "vision.image_plural", { count: meta.count })} · {meta.model}
        </span>
        <ChevronRight
          className={cn(
            "size-3 shrink-0 text-muted-foreground/70 transition-transform duration-150 motion-reduce:transition-none",
            open && "rotate-90",
          )}
        />
      </button>
      {open && (
        <div
          className={cn(
            "border-t border-border/40 px-3 py-2 text-[13px] leading-relaxed text-foreground/90",
            "scrollbar-slim max-h-72 overflow-auto whitespace-pre-wrap break-words",
          )}
        >
          {text}
        </div>
      )}
    </div>
  );
}

function isVisionDetails(d: unknown): d is { count: number; model: string } {
  return (
    !!d &&
    typeof d === "object" &&
    typeof (d as { count?: unknown }).count === "number" &&
    typeof (d as { model?: unknown }).model === "string"
  );
}
