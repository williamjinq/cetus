"use client";
import { Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { AnsiText } from "@/components/ui/ansi-text";
import type { BashResult } from "@/lib/types";
import { useTranslation } from "@/lib/i18n";

/** `details` shape stored on a `bash_exec` custom block by the reducer. */
type BashDetails =
  | { status: "running"; cwd?: string }
  | { status: "done"; result: BashResult };

interface Props {
  /** The command the user ran (without the leading `!`). */
  command: string;
  details?: unknown;
}

/** Terminal-style card for a local `!` bash-mode command: the command line up
 *  top, captured stdout/stderr below, and an exit-code badge. Renders a spinner
 *  while the command is still running. */
export function BashCard({ command, details }: Props) {
  const { t } = useTranslation("chat");
  const d = isBashDetails(details) ? details : { status: "running" as const };
  const result = d.status === "done" ? d.result : null;
  const output = result ? joinOutput(result) : "";
  const failed = !!result && (result.timedOut || result.exitCode !== 0);

  return (
    // Same fill as fenced code blocks in replies, so `!` commands, code and
    // tool output read as one family; a quiet tactile card (thin 1px bottom
    // edge, no press: it isn't clickable).
    <div className="tactile-card w-full overflow-hidden rounded-lg border-border/70 bg-muted/50 font-mono text-xs [--edge:1px] dark:bg-foreground/[0.04]">
      <div className="flex h-8 items-center gap-2 pl-3 pr-2">
        <Terminal className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <span className="shrink-0 select-none text-muted-foreground">$</span>
        <span className="min-w-0 flex-1 truncate text-foreground/90" title={command}>
          {command}
        </span>
        {d.status === "running" ? (
          <Spinner className="size-3.5 text-muted-foreground" />
        ) : (
          <Badge variant={failed ? "destructive" : "success"} className="font-sans">
            {result!.timedOut
              ? t("bash.timedOut")
              : t("bash.exit", { code: result!.exitCode })}
          </Badge>
        )}
      </div>
      {result &&
        (output ? (
          <pre className="scrollbar-slim max-h-72 overflow-auto whitespace-pre-wrap break-words px-3.5 pb-3 pt-0.5 leading-relaxed text-foreground/90">
            <AnsiText>{output}</AnsiText>
          </pre>
        ) : (
          <div className="px-3.5 pb-3 pt-0.5 italic text-muted-foreground">{t("bash.noOutput")}</div>
        ))}
    </div>
  );
}

/** stdout then stderr, separated by a blank line when both are present. */
function joinOutput(r: BashResult): string {
  const parts = [r.stdout.trimEnd(), r.stderr.trimEnd()].filter(Boolean);
  return parts.join("\n\n");
}

function isBashDetails(d: unknown): d is BashDetails {
  return !!d && typeof d === "object" && "status" in d;
}
