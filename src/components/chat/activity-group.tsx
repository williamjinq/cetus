"use client";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { Brain, ChevronRight, Layers, SquareTerminal } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ProcessBlock } from "@/lib/assistant-segments";
import { useTranslation } from "@/lib/i18n";
import { useDisclosure } from "@/lib/disclosure";
import { ToolUseCard, isCommandTool, summarizeArgs } from "./tool-use-card";
import { ThinkingBlock } from "./thinking-block";

/** A run of the agent's work (thinking and tool calls; narration stays
 *  outside as visible text) folded into one summary line — "Ran 3 commands and used 2 other
 *  tools" — that expands the full timeline in place. Always collapsed by
 *  default. A running command or wait gets a live label until it settles. */
export function ActivityGroup({
  id,
  steps,
  relatedIds,
  stepIds,
  showTurnEnded = false,
}: {
  /** Stable id (conversation + turn) so the expanded state and the per-step
   *  expanders survive the virtualized list unmounting this turn. */
  id?: string;
  steps: ProcessBlock[];
  /** Source-stable ids preserve choices when adjacent groups merge. */
  relatedIds?: string[];
  stepIds?: string[];
  /** A tool/thinking tail is not a final reply; make the stopped turn explicit. */
  showTurnEnded?: boolean;
}) {
  const { t } = useTranslation("chat");
  const [open, toggle] = useDisclosure(id, false, relatedIds);

  let commands = 0;
  let tools = 0;
  let thinking = false;
  let liveLabel = "";
  for (const s of steps) {
    if (s.kind === "thinking") thinking = true;
    if (s.kind !== "tool_use") continue;
    if (isCommandTool(s.name, s.args)) {
      commands++;
      if (s.streaming) liveLabel = t("activity.runningCommand", { command: summarizeArgs(s.args) });
    } else {
      tools++;
      if (s.streaming && s.name === "wait") liveLabel = t("activity.waiting");
    }
  }
  const plural = (key: string, count: number) => t(count === 1 ? key : `${key}_plural`, { count });
  const label =
    commands && tools
      ? t("activity.ranAndUsed", { commands: plural("activity.commands", commands), tools: plural("activity.otherTools", tools) })
      : commands
        ? t("activity.ran", { commands: plural("activity.commands", commands) })
        : tools
          ? t("activity.used", { tools: plural("activity.tools", tools) })
          : t(thinking ? "activity.thought" : "activity.updates");

  // The icon names what the group mostly did instead of a generic wrench.
  const Icon = commands ? SquareTerminal : tools ? Layers : thinking ? Brain : Layers;

  const timeline = steps.map((s, i) =>
    s.kind === "thinking" ? (
      <ThinkingBlock key={stepIds?.[i] ?? i} id={stepIds?.[i] ?? (id ? `${id}:s${i}` : undefined)} text={s.text} streaming={s.streaming} />
    ) : (
      <ToolUseCard key={stepIds?.[i] ?? i} id={stepIds?.[i] ?? (id ? `${id}:s${i}` : undefined)} block={s} />
    ),
  );

  return (
    <div className="w-full max-w-[88%]">
      <button
        onClick={toggle}
        aria-expanded={open}
        className="group/activity flex max-w-full items-center gap-2.5 py-0.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <Icon className="size-3.5 shrink-0" />
        <ShimmerText
          // Only a live step shimmers — one element per transcript. Under
          // reduced motion it stays plain muted text.
          active={Boolean(liveLabel)}
          className="truncate"
          title={liveLabel || undefined}
        >
          {showTurnEnded ? `${t("activity.turnEnded")} · ` : ""}
          {liveLabel || label}
        </ShimmerText>
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 transition-[transform,opacity] duration-150 motion-reduce:transition-none",
            open
              ? "rotate-90 opacity-100"
              : "opacity-0 group-hover/activity:opacity-100 group-focus-visible/activity:opacity-100",
          )}
        />
      </button>
      {open && (
        // A rail from the summary's icon ties the steps to their summary line.
        <div className="ml-[6px] mt-1 space-y-px border-l border-border/60 pl-2.5">{timeline}</div>
      )}
    </div>
  );
}

export { type ProcessBlock };
