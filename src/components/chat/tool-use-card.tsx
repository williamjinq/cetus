"use client";
import { memo, useMemo } from "react";
import {
  AlertCircle,
  Bot,
  Check,
  ChevronRight,
  CircleSlash,
  FileDiff,
  FilePen,
  FileText,
  Globe,
  ListTodo,
  Search,
  SquareTerminal,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { isCodexAgentCard } from "@/lib/assistant-segments";
import { toolActivityStatus } from "@/lib/tool-status";
import { invoke } from "@/lib/host/core";
import { Spinner } from "@/components/ui/spinner";
import { AnsiText } from "@/components/ui/ansi-text";
import { fileExtension, highlightSource, HLJS_THEME_CLASS, languageForExtension } from "@/lib/highlight";
import type { PiContentBlock, RenderedBlock } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { useDisclosure } from "@/lib/disclosure";

type ToolUse = Extract<RenderedBlock, { kind: "tool_use" }>;

interface SubagentStep {
  tool: string;
  detail: string;
  done: boolean;
}

interface SubagentInfo {
  type: string;
  description: string;
  status: string;
  steps: SubagentStep[];
}

interface ToolOutputInfo {
  truncated: boolean;
  totalBytes: number;
  path?: string;
}

function toolOutputInfo(details: unknown): ToolOutputInfo | null {
  if (!details || typeof details !== "object") return null;
  const value = (details as { toolOutput?: unknown }).toolOutput;
  if (!value || typeof value !== "object") return null;
  const info = value as { truncated?: unknown; totalBytes?: unknown; path?: unknown };
  return {
    truncated: info.truncated === true,
    totalBytes: typeof info.totalBytes === "number" ? info.totalBytes : 0,
    path: typeof info.path === "string" ? info.path : undefined,
  };
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/** Structured subagent progress a CLI backend (claude-code Task/Agent tool)
 *  attaches to the card's result details — the subagent's own tool calls,
 *  streamed as steps while it works. Null for ordinary tools. */
export function subagentInfo(details: unknown): SubagentInfo | null {
  if (!details || typeof details !== "object") return null;
  const sub = (details as { subagent?: unknown }).subagent;
  if (!sub || typeof sub !== "object") return null;
  const s = sub as { type?: unknown; description?: unknown; status?: unknown; steps?: unknown };
  return {
    type: typeof s.type === "string" ? s.type : "agent",
    description: typeof s.description === "string" ? s.description : "",
    status: typeof s.status === "string" ? s.status : "running",
    steps: Array.isArray(s.steps)
      ? s.steps.flatMap((x): SubagentStep[] => {
          if (!x || typeof x !== "object") return [];
          const step = x as { tool?: unknown; detail?: unknown; done?: unknown };
          return [
            {
              tool: typeof step.tool === "string" ? step.tool : "tool",
              detail: typeof step.detail === "string" ? step.detail : "",
              done: step.done === true,
            },
          ];
        })
      : [],
  };
}

function stringifyArgs(args: unknown): string {
  if (args == null) return "";
  if (typeof args === "string") return args;
  try {
    return JSON.stringify(args, null, 2);
  } catch {
    return String(args);
  }
}

/** Parsed file-tool (read/write) call: path plus optional paging args, and
 *  the written content for write calls. */
interface FileMeta {
  path: string | null;
  offset?: number;
  limit?: number;
  /** The `content` arg (write tool) — rendered as the card body. */
  content?: string;
}

/** Extract { path, offset, limit, content } from a read/write tool call (args
 *  may be an object or stringified JSON). */
function parseFileMeta(args: unknown): FileMeta {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      value = args;
    }
  }
  const meta: FileMeta = { path: null };
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const k of ["path", "file", "file_path", "filename"]) {
      const v = obj[k];
      if (typeof v === "string" && v.trim()) {
        meta.path = v.trim();
        break;
      }
    }
    const num = (v: unknown): number | undefined => {
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (typeof v === "string" && v.trim() !== "" && !Number.isNaN(Number(v))) return Number(v);
      return undefined;
    };
    meta.offset = num(obj.offset);
    meta.limit = num(obj.limit);
    if (typeof obj.content === "string") meta.content = obj.content;
  }
  return meta;
}

/** One oldText→newText replacement inside an edit tool call. */
interface EditSpec {
  oldText: string;
  newText: string;
}

/** A single line of a computed diff. */
interface DiffLine {
  type: "add" | "del" | "same";
  text: string;
}

interface EditInfo {
  path: string | null;
  edits: EditSpec[];
}

/** Extract the replacement pairs from an edit-style tool call (an `edits`
 *  array, or a bare { oldText, newText } pair — possibly stringified JSON).
 *  Null when there's nothing diff-shaped to show. */
function editChanges(args: unknown): EditInfo | null {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      value = args;
    }
  }
  if (!value || typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  let path: string | null = null;
  for (const k of ["path", "file", "file_path", "filename"]) {
    const v = obj[k];
    if (typeof v === "string" && v.trim()) {
      path = v.trim();
      break;
    }
  }
  const edits: EditSpec[] = [];
  const push = (e: Record<string, unknown>) => {
    const oldText = typeof e.oldText === "string" ? e.oldText : "";
    const newText = typeof e.newText === "string" ? e.newText : "";
    if (oldText || newText) edits.push({ oldText, newText });
  };
  if (Array.isArray(obj.edits)) {
    for (const e of obj.edits) {
      if (e && typeof e === "object") push(e as Record<string, unknown>);
    }
  } else if (obj.edits && typeof obj.edits === "object") {
    push(obj.edits as Record<string, unknown>);
  } else if (typeof obj.oldText === "string" || typeof obj.newText === "string") {
    push(obj);
  }
  return edits.length > 0 ? { path, edits } : null;
}

// Guard against pathological oldText/newText sizes that would make the LCS
// table explode — beyond this cap, fall back to a straight "removals then
// additions" dump (still correct, just not minimal).
const MAX_DIFF_LINES = 800;

/** Line diff of two strings via LCS. Empty old/new sides produce pure
 *  additions / deletions. */
function diffLines(oldText: string, newText: string): DiffLine[] {
  if (oldText === "") return newText.split("\n").map((text) => ({ type: "add" as const, text }));
  if (newText === "") return oldText.split("\n").map((text) => ({ type: "del" as const, text }));
  const a = oldText.split("\n");
  const b = newText.split("\n");
  if (a.length > MAX_DIFF_LINES || b.length > MAX_DIFF_LINES) {
    return [
      ...a.map((text) => ({ type: "del" as const, text })),
      ...b.map((text) => ({ type: "add" as const, text })),
    ];
  }
  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i..] and b[j..] — walking backwards keeps the
  // reconstruction (which only ever looks at dp[i+1] / dp[i][j+1]) in one pass.
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "del", text: a[i] });
      i++;
    } else {
      out.push({ type: "add", text: b[j] });
      j++;
    }
  }
  while (i < n) out.push({ type: "del", text: a[i++] });
  while (j < m) out.push({ type: "add", text: b[j++] });
  return out;
}

/** Diff line tints from the theme's semantic tokens, with a 2px gutter rail so
 *  the change reads even where the tint is faint. */
const DIFF_ADD_CLASS = "bg-success/10 text-foreground shadow-[inset_2px_0_0_var(--color-success)]";
const DIFF_DEL_CLASS = "bg-destructive/10 text-foreground/80 shadow-[inset_2px_0_0_var(--color-destructive)]";

/** Shared surface for every expanded tool body (args, command, output, diff). */
const SURFACE_CLASS =
  "scrollbar-slim max-h-64 overflow-auto rounded-md border border-border/50 bg-muted/40 px-2.5 py-2 font-mono text-[11.5px] leading-relaxed";

function countDiff(diffs: DiffLine[][]): { adds: number; dels: number } {
  let adds = 0;
  let dels = 0;
  for (const d of diffs) {
    for (const l of d) {
      if (l.type === "add") adds++;
      else if (l.type === "del") dels++;
    }
  }
  return { adds, dels };
}

/** Terminal-ish unified diff for one edit tool call: file header with a
 *  diffstat, then `-`/`+` lines colored like git. Diffs are computed once by
 *  the parent (memoized on the args) and passed in. */
function EditDiffView({
  path,
  edits,
  diffs,
  stat,
}: {
  path: string | null;
  edits: EditSpec[];
  diffs: DiffLine[][];
  stat: { adds: number; dels: number };
}) {
  return (
    <div className="overflow-hidden rounded-md border border-border/50 bg-muted/40 font-mono text-[11.5px]">
      {path && (
        <div className="flex items-center gap-1.5 border-b border-border/40 px-2.5 py-1 text-2xs text-muted-foreground">
          <FileDiff className="size-3 shrink-0" />
          <span className="min-w-0 truncate" title={path}>
            {path}
          </span>
          <span className="ml-auto shrink-0 tabular-nums text-success">+{stat.adds}</span>
          <span className="shrink-0 tabular-nums text-destructive">−{stat.dels}</span>
        </div>
      )}
      <div className="scrollbar-slim max-h-64 overflow-auto">
        {diffs.map((d, i) => (
          <div key={i}>
            {edits.length > 1 && (
              <div className="border-y border-border/30 px-2.5 py-0.5 text-2xs text-muted-foreground">
                {i + 1} / {edits.length}
              </div>
            )}
            <pre className="py-1 leading-relaxed">
              {d.map((line, j) => (
                <div
                  key={j}
                  className={cn(
                    "flex whitespace-pre-wrap break-words pr-2.5",
                    line.type === "add"
                      ? DIFF_ADD_CLASS
                      : line.type === "del"
                        ? DIFF_DEL_CLASS
                        : "text-muted-foreground",
                  )}
                >
                  <span className="w-5 shrink-0 select-none text-center text-muted-foreground">
                    {line.type === "add" ? "+" : line.type === "del" ? "\u2212" : ""}
                  </span>
                  <span className="min-w-0">{line.text || " "}</span>
                </div>
              ))}
            </pre>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Extract the shell command from a bash-style tool call — the tool name
 *  mentions bash, or the args carry a `command`/`cmd` field (a command runner
 *  by any name). Handles both object args ({ command: "…" }) and stringified
 *  JSON. Returns null when there's nothing command-shaped to show; the caller
 *  then falls back to the raw JSON args. */
function bashCommand(name: string, args: unknown): string | null {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      value = args;
    }
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    for (const k of ["command", "cmd"]) {
      const v = obj[k];
      if (typeof v === "string" && v.trim()) return v;
    }
  }
  // A bare-string arg on a bash-named tool is the command itself.
  if (typeof value === "string" && value.trim() && /bash/i.test(name)) return value;
  return null;
}

/** The runner's own one-line summary of a shell call (Claude's Bash and
 *  OpenCode's bash both take a `description` arg), when it gave one. */
function commandDescription(args: unknown): string | null {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const d = (value as Record<string, unknown>).description;
  return typeof d === "string" && d.trim() ? collapseWhitespace(d) : null;
}

/** First non-empty line of a command, with an ellipsis when more follows —
 *  a heredoc script collapses to `python3 - <<'EOF' …` instead of a wall of
 *  flattened code. */
function commandHeadline(cmd: string): string {
  const lines = cmd.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return "";
  return lines.length > 1 ? `${collapseWhitespace(lines[0])} …` : collapseWhitespace(lines[0]);
}

/** A shell-command step (counted as "commands" in the activity summary). */
export function isCommandTool(name: string, args: unknown): boolean {
  return /bash|shell|exec_command|command/i.test(name) || bashCommand(name, args) !== null;
}

/** A short, single-line preview of a tool's args — the most useful field
 *  flattened to one line (e.g. a bash command, a file path, a query). Shown
 *  dimmed next to the tool name so a collapsed step still says what it did. */
export function summarizeArgs(args: unknown): string {
  let value: unknown = args;
  if (typeof args === "string") {
    try {
      value = JSON.parse(args);
    } catch {
      value = args;
    }
  }
  if (value == null) return "";
  if (typeof value === "string") return collapseWhitespace(value);
  if (typeof value !== "object") return collapseWhitespace(String(value));
  const obj = value as Record<string, unknown>;
  // Prefer the fields that usually carry the "what" of a call.
  for (const k of ["command", "cmd", "path", "file", "file_path", "query", "url", "pattern", "name"]) {
    const v = obj[k];
    if (typeof v !== "string" || !v.trim()) continue;
    return k === "command" || k === "cmd" ? commandHeadline(v) : collapseWhitespace(v);
  }
  // Fall back to the first stringy value.
  for (const v of Object.values(obj)) {
    if (typeof v === "string" && v.trim()) return collapseWhitespace(v);
  }
  return "";
}

function collapseWhitespace(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

function flattenResultContent(content: PiContentBlock[] | undefined): string {
  if (!content) return "";
  return content
    .map((c) => {
      if (c.type === "text") return c.text;
      return `[${c.type}]`;
    })
    .join("\n");
}

/** What a tool call did, for the row's humanized verb + icon. */
type ToolKind = "run" | "read" | "edit" | "write" | "search" | "fetch" | "todo" | "agent" | "other";

const TOOL_ICONS: Record<ToolKind, LucideIcon> = {
  run: SquareTerminal,
  read: FileText,
  edit: FilePen,
  write: FilePen,
  search: Search,
  fetch: Globe,
  todo: ListTodo,
  agent: Bot,
  other: Wrench,
};

function toolKind(name: string, isCommand: boolean, isEdit: boolean, isSubagent: boolean): ToolKind {
  if (isSubagent) return "agent";
  if (isCommand) return "run";
  if (isEdit) return "edit";
  const n = name.trim().toLowerCase();
  if (n === "read" || n === "read_file" || n === "view") return "read";
  if (n === "edit" || n === "multiedit" || n === "multi_edit" || n === "str_replace" || n === "apply_patch") return "edit";
  if (n === "write" || n === "write_file") return "write";
  if (n === "grep" || n === "glob" || n === "find" || n === "search" || n === "ls" || n === "web_search" || n === "websearch")
    return "search";
  if (n === "web_fetch" || n === "webfetch" || n === "fetch") return "fetch";
  if (n.startsWith("todo") || n === "update_plan") return "todo";
  if (n === "task" || n === "agent" || n === "subagent") return "agent";
  return "other";
}

/** Last path segment, for a compact file target (full path goes in the title). */
function basename(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const i = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return i >= 0 ? trimmed.slice(i + 1) || trimmed : trimmed;
}

/** One compact step in the activity timeline: a single hover-able line that
 *  expands to show args + result. Borderless on purpose — it lives inside the
 *  activity group's bordered panel. Memoized on `block`: a settled tool keeps
 *  its ref while a sibling streams, so it stops re-rendering once done. */
export const ToolUseCard = memo(function ToolUseCard({ id, block }: { id?: string; block: ToolUse }) {
  const { t } = useTranslation("chat");
  const [open, toggle] = useDisclosure(id);
  const status = toolActivityStatus(block);
  const isError = status === "error";
  // Read-style tools surface file contents; highlight the result by the file's
  // extension when we can pin a language, so a settled `read` shows colored
  // code instead of a plain dump. Skipped on errors (keep the warning tint).
  const resultText = block.result
    ? Array.isArray(block.result.content)
      ? flattenResultContent(block.result.content)
      : ""
    : "";
  // Only treat the built-in file tools as read/write cards. Prefix matching
  // also catches unrelated tools such as read_mcp_resource and write_stdin,
  // hiding their args and (for writes without `content`) their result body.
  const normalizedToolName = block.name.trim().toLowerCase();
  const isReadTool = normalizedToolName === "read" || normalizedToolName === "read_file";
  const isWriteTool = normalizedToolName === "write" || normalizedToolName === "write_file";
  const isFileTool = isReadTool || isWriteTool;
  const fileMeta = useMemo(() => (isFileTool ? parseFileMeta(block.args) : null), [isFileTool, block.args]);
  const filePath = fileMeta?.path ?? null;
  const fileExt = filePath ? fileExtension(filePath) : "";
  // What the card displays as the body: read → the result text (the file
  // contents the model saw); write → the `content` arg itself (the result is
  // only a confirmation string). On errors, fall back to the result text so an
  // error message still shows with the warning tint.
  const bodyText =
    isReadTool || (isWriteTool && isError)
      ? resultText
      : isWriteTool
        ? (fileMeta?.content ?? "")
        : resultText;
  // Highlight the body by file extension when a language can be pinned and
  // there's something to highlight. Skipped on errors (keep the warning tint).
  const highlighted = useMemo(
    () =>
      !isError && filePath !== null && bodyText !== "" && languageForExtension(fileExt)
        ? highlightSource(bodyText, fileExt)
        : null,
    [isError, filePath, fileExt, bodyText],
  );
  const subagent = subagentInfo(block.result?.details);
  const outputInfo = toolOutputInfo(block.result?.details);
  // Codex child threads may outlive the root turn, so agent_end can clear the
  // generic streaming bit while the structured subagent state is still live.
  const isRunning = status === "running";
  // A settled (non-streaming) tool call that never got a result was interrupted
  // — the run was aborted or pi died before the tool returned. Show a terminal
  // "interrupted" state instead of a spinner that never resolves.
  const isIncomplete = status === "incomplete";
  const cmd = useMemo(() => bashCommand(block.name, block.args), [block.name, block.args]);
  const cmdDescription = useMemo(() => (cmd !== null ? commandDescription(block.args) : null), [cmd, block.args]);
  const editInfo = useMemo(() => editChanges(block.args), [block.args]);
  const editDiffs = useMemo(
    () => (editInfo ? editInfo.edits.map((e) => diffLines(e.oldText, e.newText)) : null),
    [editInfo],
  );
  const editStat = useMemo(() => (editDiffs ? countDiff(editDiffs) : null), [editDiffs]);
  // Trailing meta for the file header (read: offset/limit, write: size).
  const fileMetaParts = useMemo(() => {
    const parts: string[] = [];
    if (fileMeta?.offset != null) parts.push(`offset ${fileMeta.offset}`);
    if (fileMeta?.limit != null) parts.push(`limit ${fileMeta.limit}`);
    if (fileMeta?.content != null) parts.push(formatBytes(fileMeta.content.length));
    return parts;
  }, [fileMeta]);
  const delegated = isCodexAgentCard(block);
  const agentName = subagent?.description.split("/").filter(Boolean).at(-1);
  const agentLabel = delegated && subagent
    ? t(isRunning ? "tool.agentStarted" : status === "settled" ? "tool.agentFinished" : "tool.agentStopped", {
        agent: subagent.description.startsWith("/root/") && agentName ? agentName : subagent.type,
      })
    : null;
  const kind = toolKind(block.name, cmd !== null, editInfo !== null, !!subagent);
  const KindIcon = TOOL_ICONS[kind];
  const verb =
    kind === "run" ? t("tool.verb.run")
    : kind === "read" ? t("tool.verb.read")
    : kind === "edit" ? t("tool.verb.edit")
    : kind === "write" ? t("tool.verb.write")
    : kind === "search" ? t("tool.verb.search")
    : kind === "fetch" ? t("tool.verb.fetch")
    : kind === "todo" ? t("tool.verb.todo")
    : block.name;
  // The thing the verb acted on: a file basename (full path in the tooltip),
  // the command (or the runner's own description of it), else the most useful
  // arg flattened to one line.
  const targetPath = editInfo?.path ?? filePath;
  const target: { text: string; title: string; mono: boolean } | null = subagent
    ? { text: [subagent.type, subagent.description].filter(Boolean).join(" — "), title: subagent.description, mono: false }
    : cmd !== null
      ? cmdDescription
        ? { text: cmdDescription, title: cmd, mono: false }
        : { text: commandHeadline(cmd), title: cmd, mono: true }
      : targetPath && (kind === "read" || kind === "edit" || kind === "write")
        ? { text: basename(targetPath), title: targetPath, mono: false }
        : kind === "todo"
          ? null
          : (() => {
              const text = summarizeArgs(block.args);
              return text ? { text, title: text, mono: false } : null;
            })();
  // Subagent steps: keep the list glanceable while running — last few steps
  // inline, the full history behind the expander.
  const steps = subagent?.steps ?? [];
  const visibleSteps = open ? steps : steps.slice(-5);
  const hiddenSteps = steps.length - visibleSteps.length;
  const showArgs = block.args != null && !isFileTool;

  return (
    <div data-tool-call-id={block.id} data-tool-name={block.name}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="group/tool flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] leading-6 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <KindIcon className={cn("size-3.5 shrink-0", isError ? "text-destructive" : "text-muted-foreground/80")} />
        {agentLabel ? (
          <span className="min-w-0 truncate text-muted-foreground group-hover/tool:text-foreground/80">{agentLabel}</span>
        ) : block.name ? (
          <>
            <span className="shrink-0 text-muted-foreground group-hover/tool:text-foreground/80">{verb}</span>
            {target && (
              <span
                className={cn("min-w-0 truncate text-muted-foreground group-hover/tool:text-foreground/80", target.mono && "font-mono text-[0.92em]")}
                title={target.title}
              >
                {target.text}
              </span>
            )}
          </>
        ) : (
          <span className="italic text-muted-foreground">{t("tool.calling")}</span>
        )}
        {editStat !== null && !subagent && (
          <span className="flex shrink-0 items-center gap-1 text-2xs tabular-nums">
            <span className="text-success">+{editStat.adds}</span>
            <span className="text-destructive">−{editStat.dels}</span>
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground">
          {isError ? (
            <AlertCircle className="size-3.5 text-destructive" />
          ) : isRunning ? (
            <Spinner className="size-3" />
          ) : isIncomplete ? (
            <CircleSlash className="size-3.5 text-muted-foreground/80" />
          ) : null}
          <ChevronRight
            className={cn(
              "size-3 text-muted-foreground/70 transition-[transform,opacity] duration-150 motion-reduce:transition-none",
              open
                ? "rotate-90 opacity-100"
                : "opacity-0 group-hover/tool:opacity-100 group-focus-visible/tool:opacity-100",
            )}
          />
        </span>
      </button>
      {steps.length > 0 && (open || !delegated) && (
        <div className="ml-[1.875rem] space-y-0.5 pb-1 pr-2">
          {hiddenSteps > 0 && (
            <div className="text-2xs text-muted-foreground/70">
              {t("tool.earlierSteps", { count: hiddenSteps })}
            </div>
          )}
          {visibleSteps.map((s, i) => (
            <div key={hiddenSteps + i} className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {s.done ? (
                <Check className="h-2.5 w-2.5 shrink-0 text-success/80" />
              ) : isRunning ? (
                <Spinner className="size-2.5" />
              ) : (
                <CircleSlash className="h-2.5 w-2.5 shrink-0" />
              )}
              <span className="shrink-0 font-mono">{s.tool}</span>
              {s.detail && <span className={open && delegated ? "min-w-0 whitespace-pre-wrap break-words" : "min-w-0 truncate"}>{s.detail}</span>}
            </div>
          ))}
        </div>
      )}
      {open && (showArgs || block.result) && (
        // A rail under the row's icon ties the detail to its summary line.
        <div className="ml-[0.875rem] space-y-1.5 border-l border-border/50 pb-1.5 pl-[0.9375rem] pr-1 pt-0.5">
          {/* File tools (read/write) skip the raw JSON args entirely — the
              path and paging/size args surface as a header on the result. */}
          {showArgs &&
            (editInfo !== null && editDiffs !== null && editStat !== null ? (
              <EditDiffView path={editInfo.path} edits={editInfo.edits} diffs={editDiffs} stat={editStat} />
            ) : cmd !== null ? (
              <pre className={cn(SURFACE_CLASS, "max-h-48 whitespace-pre-wrap break-words")}>
                <span className="select-none text-muted-foreground">$ </span>
                {cmd}
              </pre>
            ) : (
              <pre className={cn(SURFACE_CLASS, "max-h-48 whitespace-pre-wrap break-words")}>{stringifyArgs(block.args)}</pre>
            ))}
          {block.result && (
            <section className="space-y-1">
              {cmd !== null && showArgs && (
                <div className="text-2xs text-muted-foreground">{t("tool.output")}</div>
              )}
              {filePath !== null && (
                <div className="flex items-center gap-1.5 px-0.5 font-mono text-2xs text-muted-foreground">
                  <FileText className="size-3 shrink-0" />
                  <span className="min-w-0 truncate" title={filePath}>
                    {filePath}
                  </span>
                  {fileMetaParts.length > 0 && (
                    <span className="ml-auto shrink-0">{fileMetaParts.join(" · ")}</span>
                  )}
                </div>
              )}
              {highlighted !== null ? (
                <pre className={cn(SURFACE_CLASS, "max-h-72", HLJS_THEME_CLASS)}>
                  <code dangerouslySetInnerHTML={{ __html: highlighted }} />
                </pre>
              ) : (
                <pre
                  className={cn(
                    SURFACE_CLASS,
                    "max-h-72 whitespace-pre-wrap break-words",
                    isError && "text-destructive",
                  )}
                >
                  <AnsiText>{bodyText}</AnsiText>
                </pre>
              )}
              {outputInfo?.truncated && (
                <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
                  <span>{t("tool.outputTruncated", { size: formatBytes(outputInfo.totalBytes) })}</span>
                  {outputInfo.path && (
                    <button
                      type="button"
                      className="shrink-0 underline underline-offset-2 hover:text-foreground"
                      onClick={() => invoke("open_path", { path: outputInfo.path }).catch(console.error)}
                    >
                      {t("tool.openFullOutput")}
                    </button>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
});
