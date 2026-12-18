"use client";
import { ChevronDown, ChevronRight, Wrench } from "lucide-react";
import type { ProcessBlock } from "@/lib/assistant-segments";
import { useTranslation } from "@/lib/i18n";
import { useDisclosure } from "@/lib/disclosure";
import { ToolUseCard, isCommandTool, summarizeArgs } from "./tool-use-card";
import { ThinkingBlock } from "./thinking-block";
import { toolActivityStatus } from "@/lib/tool-status";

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
  let failed = 0;
  let liveLabel = "";
  for (const s of steps) {
    if (s.kind === "thinking") thinking = true;
    if (s.kind !== "tool_use") continue;
    if (toolActivityStatus(s) === "error") failed++;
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
        <Wrench className="size-3.5 shrink-0" />
        <span className="truncate" title={liveLabel || undefined}>
          {showTurnEnded ? `${t("activity.turnEnded")} · ` : ""}
          {liveLabel || label}
        </span>
        {failed > 0 && !liveLabel && (
          // A failed step must not hide behind a neutral summary.
          <span className="shrink-0 text-destructive">· {t("activity.failed", { count: failed })}</span>
        )}
        {open ? (
          <ChevronDown className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 opacity-0 transition-opacity group-hover/activity:opacity-100" />
        )}
      </button>
      {open && <div className="mt-1 space-y-0.5">{timeline}</div>}
    </div>
  );
}

export { type ProcessBlock };
