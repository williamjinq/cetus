"use client";
import { memo } from "react";
import { ChevronRight, Brain } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { useDisclosure } from "@/lib/disclosure";

/** The last non-empty line of the thought, as a one-line collapsed preview.
 *  lastIndexOf scans from the end, so this stays cheap on long chains of
 *  thought that grow every streaming tick. Bold markers (`**Planning**`, the
 *  usual section header) are dropped; nothing else is parsed. */
function lastLine(text: string): string {
  let end = text.length;
  while (end > 0) {
    const start = text.lastIndexOf("\n", end - 1) + 1;
    const line = text.slice(start, end).trim();
    if (line) return line.replace(/\*\*/g, "").slice(0, 240);
    end = start - 1;
  }
  return "";
}

/** One compact "thinking" step in the activity timeline. Borderless row that
 *  expands to reveal the raw chain-of-thought. Matches the tool-step styling so
 *  the two read as a single timeline. `id` persists the expanded state across
 *  the virtualized list unmounting this turn. */
export const ThinkingBlock = memo(function ThinkingBlock({ id, text, streaming }: { id?: string; text: string; streaming?: boolean }) {
  const { t } = useTranslation("chat");
  const [open, toggle] = useDisclosure(id);
  const preview = open ? "" : lastLine(text);
  return (
    <div>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="group/thinking flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] leading-6 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Brain className="size-3.5 shrink-0 text-muted-foreground/80" />
        <span
          className={cn(
            "shrink-0 text-muted-foreground",
            // The shimmer paints its own gradient through transparent text;
            // keep the hover color off it so the two never fight.
            streaming ? "motion-safe:animate-shimmer-text" : "group-hover/thinking:text-foreground/80",
          )}
        >
          {streaming ? t("thinking.title") : t("thinking.done")}
        </span>
        {preview && <span className="min-w-0 truncate text-muted-foreground/70">{preview}</span>}
        <ChevronRight
          className={cn(
            "ml-auto size-3 shrink-0 text-muted-foreground/70 transition-[transform,opacity] duration-150 motion-reduce:transition-none",
            open
              ? "rotate-90 opacity-100"
              : "opacity-0 group-hover/thinking:opacity-100 group-focus-visible/thinking:opacity-100",
          )}
        />
      </button>
      {open && (
        // Plain text, no markdown parse: keeps an expanded chain of thought
        // cheap inside the virtualized list. Sans, not mono — it is prose.
        <div className="scrollbar-slim mb-1 ml-[0.875rem] mt-0.5 max-h-80 overflow-y-auto whitespace-pre-wrap break-words border-l border-border/60 pb-1 pl-[0.9375rem] pr-1 text-[13px] leading-relaxed text-muted-foreground">
          {text}
        </div>
      )}
    </div>
  );
});
