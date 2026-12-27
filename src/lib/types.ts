// Shared types between Rust backend and React frontend.
// pi event JSON is forwarded verbatim; we narrow it per event type below.

// The built-in model is DeepSeek V4.1 Flash. Legacy "pro" selections are
// accepted and mapped to Flash by the host. Custom models use
// "<provider-id>/<model-id>" in the same model slot.
export type DsModel = "flash";
export type ModelId = string;
/** pi's full thinking-level axis. Older cetus persisted only
 *  "non_think" / "think_high" / "think_max" — `normalizeReasoningLevel`
 *  maps those aliases forever (the Rust side parses them too). */
export type ReasoningLevel =
  | "off"
  | "minimal"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

/** All levels in pi's escalation order (mirrors the runtime's
 *  EXTENDED_THINKING_LEVELS; clamping and pickers walk this order). */
export const REASONING_LEVELS: ReasoningLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

/** Accept legacy persisted tokens (localStorage, old automations). */
export function normalizeReasoningLevel(raw: string): ReasoningLevel {
  if (raw === "non_think") return "off";
  if (raw === "think_high") return "high";
  if (raw === "think_max") return "max";
  return (REASONING_LEVELS as string[]).includes(raw)
    ? (raw as ReasoningLevel)
    : "high";
}

export interface ModelChoice {
  model: ModelId;
  reasoning: ReasoningLevel;
}

// ---- Custom model providers -------------------------------------------------

/** One model exposed by a custom provider. Mirrors the Rust `CustomModel`
 *  (backend/src/custom_models.rs). */
export interface CustomModel {
  /** Model id at the provider's endpoint (e.g. "gpt-4o"). */
  id: string;
  /** Display name; empty = show the id. */
  name: string;
  /** Model accepts image input (pi then passes attachments through natively). */
  vision: boolean;
  /** Model takes a reasoning-effort knob; `thinkingLevels` selects which
   *  of pi's seven levels it exposes. */
  reasoning: boolean;
  /** Enabled thinking levels → endpoint token ("" = send the level name).
   *  Levels absent from the map are unavailable for this model. */
  thinkingLevels: Partial<Record<ReasoningLevel, string>>;
  /** How the effort reaches the request body: "" = standard reasoning_effort;
   *  "deepseek" | "openrouter" | "together" = that vendor's field shape. */
  thinkingFormat: string;
  /** Context window in tokens; 0 = default. */
  contextWindow: number;
  /** Max output tokens; 0 = default. */
  maxTokens: number;
  /** Optional unit prices in USD per 1M tokens for metered cost estimates. */
  inputPrice?: number | null;
  outputPrice?: number | null;
  cacheReadPrice?: number | null;
}

/** A user-configured OpenAI-compatible provider. Mirrors the Rust
 *  `CustomProvider`. */
export interface CustomProvider {
  /** Stable id ("custom-<slug>"), minted by the backend on first save. */
  id: string;
  name: string;
  baseUrl: string;
  models: CustomModel[];
}

/** Provider plus key presence as the settings UI sees it (the raw key never
 *  crosses IPC unmasked in a list). */
export interface CustomProviderView extends CustomProvider {
  hasKey: boolean;
  maskedKey: string;
}

// ---- Quick launcher -------------------------------------------------------

/** A launcher trigger. `off` leaves that function unbound. */
export type QuickGesture =
  | "off"
  | "both_cmd"
  | "both_opt"
  | "double_cmd"
  | "double_opt";
export type QuickSessionMode = "new" | "last";

export interface QuickSettings {
  /** Master switch for the global gesture. */
  enabled: boolean;
  /** Gesture that opens the launcher *without* a screenshot. */
  gesturePlain: QuickGesture;
  /** Gesture that opens the launcher *with* a screenshot attached. */
  gestureShot: QuickGesture;
  /** Configurable global hotkey (for example "Cmd+Shift+K" on macOS or
   *  "Ctrl+Shift+K" on Windows) that
   *  brings cetus to the front, switching desktops if it's on another. Empty
   *  string = no hotkey. */
  summonHotkey: string;
  sessionMode: QuickSessionMode;
  /** Register cetus as a login item so it starts (in the tray) at login. */
  launchOnStartup: boolean;
  /** Silently check for and install app updates in the background at launch
   *  (applied on next launch). On by default; takes effect next launch. */
  autoUpdate: boolean;
  /** Ask "Quit Cetus?" before quitting (Cmd+Q, menu, tray). On by default. */
  confirmQuit: boolean;
  /** Keep the Mac from idle-sleeping while an agent turn is running.
   *  System sleep only: the display still sleeps and locks. */
  keepAwakeWhileWorking: boolean;
}

export const DEFAULT_QUICK_SETTINGS: QuickSettings = {
  enabled: true,
  gesturePlain: "both_cmd",
  gestureShot: "off",
  summonHotkey: "",
  sessionMode: "new",
  launchOnStartup: false,
  autoUpdate: true,
  confirmQuit: true,
  keepAwakeWhileWorking: true,
};

/** Metadata for an available app update (from the release manifest). */
export interface UpdateMeta {
  /** Version offered by the manifest. */
  version: string;
  /** Version currently running. */
  currentVersion: string;
  /** Release notes, if any. */
  notes?: string | null;
  /** On `update-ready`: show the sidebar "Restart to update" button. False
   *  for a silent auto-update, which applies itself when the user is away. */
  promptRestart?: boolean;
}

/** Progress emitted while the native updater downloads an app update. */
export interface UpdateDownloadProgress {
  downloaded: number;
  total?: number | null;
  /** Download completed and the swap is staged. */
  finished: boolean;
  /** Download ended without staging anything. */
  failed: boolean;
  /** Version being fetched — the download outlives the surface that started it. */
  version?: string | null;
}

/** Bare base64 screen capture (no `data:` prefix), as pi-ai ImageContent. */
export interface QuickScreenshot {
  data: string;
  mimeType: string;
}

/** An attachment collected by the quick launcher. Images use the model's image
 * channel; other files are persisted once the main window picks a conversation. */
export type QuickAttachment =
  | { type: "image"; data: string; mimeType: string; name: string }
  | { type: "file"; data: string; mimeType: string; name: string; sizeBytes: number };

/** Ambient context captured the moment the launcher is summoned — what the user
 *  was looking at before the panel took focus. Every field is best-effort and may
 *  be empty. Mirrors Rust's `AmbientContext`. */
export interface QuickContext {
  app: string;
  bundleId: string;
  url: string;
  title: string;
  selection: string;
}

/** Payload Rust pushes to the quick window when the launcher fires. */
export interface QuickOpenPayload {
  screenshot: QuickScreenshot | null;
  screenshotDefault: boolean;
  /** Whether macOS Screen Recording permission is granted. Lets the panel show
   *  the grant-permission hint only when truly denied — not as a flash before
   *  the first capture lands. */
  screenshotPermission: boolean;
  /** Ambient context captured pre-focus; null when no screenshot rode along.
   *  The browser URL is filled in later via a `quick-open-url` event. */
  context: QuickContext | null;
  sessionMode: QuickSessionMode;
  /** Token for this open; echoed by `quick-open-url` so a late URL from an
   *  earlier open is ignored. */
  openId: number;
}

/** Deferred browser URL for the current open, fetched after the panel presents
 *  so its AppleScript latency stays off the first-paint path. */
export interface QuickOpenUrlPayload {
  url: string;
  title: string;
  openId: number;
}

/** Coding-agent runtime for a conversation. "pi" is the built-in Cetus
 *  harness; claude-code / codex are headless CLI backends orchestrated
 *  per-turn (spawned in a git worktree, streamed through the same chat UI). */
export type BackendId =
  | "pi"
  | "claude-code"
  | "codex"
  | "opencode"
  | "grok"
  | "kimi"
  | "antigravity"
  | "dsh";

/** Where a CLI-backend conversation's isolated changes live (git repo
 *  workspaces only). `exists` is false until the first turn creates it. */
export interface WorktreeInfo {
  path: string;
  branch: string;
  exists: boolean;
}

/** One question of a claude-code AskUserQuestion tool call. */
export interface CliAskQuestion {
  question: string;
  /** Short chip label (≤12 chars). */
  header: string;
  options: { label: string; description?: string }[];
  multiSelect: boolean;
}

/** A blocking request from any runtime that waits on the human, surfaced in
 *  the chat and on Threads cards. Claude Code sends its stream-json
 *  control_request shape; Codex app-server sends reverse JSON-RPC requests
 *  (request_user_input, MCP elicitations, command / file-change approvals);
 *  ACP runtimes send session/request_permission. These are answered via
 *  api.cliControlRespond. pi extension dialogs (`source: "pi"`, kind
 *  `extension_ui`, the dialog itself in `input`) are answered via
 *  api.extensionUiRespond instead. */
export interface CliControlRequest {
  type: "cli_control_request";
  requestId: string | number;
  source?: "claude-code" | "codex" | "acp" | "dsh" | "pi";
  requestKind?:
    | "request_user_input"
    | "mcp_elicitation"
    | "command_approval"
    | "file_change_approval"
    | "extension_ui";
  toolName: string;
  input: Record<string, unknown> & { questions?: CliAskQuestion[] };
  toolUseId: string | number | null;
  suggestions?: unknown;
}

/** One live background task owned by a conversation's CLI session (a Monitor,
 *  async Agent/Workflow, or background Bash). These outlive model turns — a
 *  Monitor can wake the agent long after the reply settled — so the bridge
 *  streams the full live set as `cli_background_tasks` snapshots and the chat
 *  pane renders them as a standing strip. */
export interface CliBackgroundTask {
  taskId: string;
  /** Subagent type or task kind: "Monitor", "Bash", "Explore", "Workflow", … */
  kind: string;
  description: string;
  /** Latest task_progress line, if any. */
  statusText?: string;
  /** The launching Agent/Bash tool call — the card the strip jumps to. */
  toolUseId?: string;
  /** Epoch ms the task started. The bridge stamps tasks it saw launch; for
   *  ones it only learned about after a resume, the store stamps first sight. */
  startedAt?: number;
  /** Epoch ms of the latest progress line or subagent step. */
  lastActivityAt?: number;
  /** Subagent tool calls observed so far. */
  stepCount?: number;
  /** Running totals from claude's task_progress.usage. */
  toolUses?: number;
  totalTokens?: number;
}

/** One native slash command reported by a CLI backend's initialize handshake
 *  (claude-code: built-ins like /usage /compact /context plus every skill).
 *  Surfaced as a `cli_commands` event when the session process boots; the
 *  composer merges them into the slash menu and passes the picked token to
 *  the CLI verbatim. */
export interface CliSlashCommand {
  name: string;
  description: string;
  argumentHint: string;
  /** Runtime-native entry type. Claude reports both built-ins and skills in
   *  one catalog; Codex's skills/list entries are always skills. */
  kind?: "command" | "skill";
}

/** Claude's unified rate-limit heartbeat (`rate_limit_event`), forwarded by
 *  the bridge as a `cli_rate_limit` event after each API call. Account-level
 *  (not per conversation), so the store keeps one snapshot per runtime and
 *  the runtime picker renders it as a quota line. */
export interface CliRateLimitInfo {
  /** "allowed" | "allowed_warning" | "rejected" */
  status: string;
  /** 0..1 fraction of the window used; the CLI includes it only near/over
   *  the warning threshold. */
  utilization?: number;
  /** Epoch seconds when the window resets. */
  resetsAt?: number;
  /** "five_hour" | "seven_day" | "overage" … */
  rateLimitType?: string;
  isUsingOverage?: boolean;
}

/** Latest model-context occupancy reported by a CLI session. Unlike account
 * quota this is conversation-scoped and represents the most recent model
 * request, not cumulative tokens spent across the thread. */
export interface CliContextUsage {
  usedTokens: number;
  contextWindow: number;
  /** Raw vendor protocol bytes observed since this runtime connection began.
   *  This catches media-heavy transcripts that token-based compact thresholds
   *  do not see. */
  transcriptBytes?: number;
}

/** Persisted coding-runtime preferences. */
export interface CliAgentSettings {
  /** Skip the CLIs' permission prompts (headless turns can't answer them). */
  bypassApprovals: boolean;
  /** Run each conversation in its own git worktree/branch instead of the
   *  workspace's working tree. Off by default. */
  isolateInWorktree: boolean;
  /** Show Claude Code's predicted next prompt in an empty composer. */
  promptSuggestions: boolean;
  /** Runtime visibility in the pickers. Any of them — the built-in Cetus
   *  (`pi`) included — can be switched off; at least one always stays on. */
  piEnabled: boolean;
  claudeCodeEnabled: boolean;
  codexEnabled: boolean;
  opencodeEnabled: boolean;
  grokEnabled: boolean;
  kimiEnabled: boolean;
  antigravityEnabled: boolean;
  dshEnabled: boolean;
  /** Picker order over runtime ids and preset ids, interleaved. Unknown ids
   *  are discarded; missing runtimes and presets append. */
  runtimeOrder: string[];
  /** User-defined runtime presets: a runtime pinned to one model/effort
   *  combination. Selecting a preset never mutates it. */
  runtimePresets: RuntimePreset[];
}

/** One saved runtime + model/effort combination, shown alongside plain
 *  runtimes in pickers. `id` is an opaque unique key referenced from
 *  `runtimeOrder`. */
export interface RuntimePreset {
  id: string;
  backend: BackendId;
  model: string;
  effort: string;
}

/** What a CLI backend actually runs when no override is set, resolved from
 *  the vendor's config on disk (claude settings.json / codex config.toml), so
 *  the tuning menu can echo "Default (Opus)" instead of a bare "Default".
 *  `models` is the CLI's own live catalog; null → use the static fallback
 *  catalog. */
export interface CliDefaults {
  model: string | null;
  effort: string | null;
  models: { id: string; label: string; efforts?: string[]; defaultEffort?: string | null; aliases?: string[] }[] | null;
}

/** Payload the quick panel forwards to the main window on submit. */
export interface QuickLaunchPayload {
  text: string;
  image: QuickScreenshot | null;
  /** Files manually pasted or picked in the launcher. */
  attachments: QuickAttachment[];
  sessionMode: QuickSessionMode;
  /** Repo the launched task should run in; null → backend default workspace. */
  workspaceDir: string | null;
  /** Model + reasoning chosen in the launcher's model picker. */
  model: ModelId;
  reasoning: ReasoningLevel;
  /** Ambient context the user kept on the panel; null when none/all removed. */
  context: QuickContext | null;
  /** Coding-agent runtime chosen in the launcher (Cetus / Claude Code /
   *  Codex). Applied to newly-created conversations only. */
  backend: BackendId;
  /** CLI backends' model override ("" = the CLI's own default). */
  cliModel: string;
  /** CLI backends' reasoning-effort override ("" = the CLI's default). */
  cliEffort: string;
  /** "Create more": launch in the background and keep the launcher open. */
  keepOpen?: boolean;
  /** Open the main app after sending; defaults to true. Create more takes precedence. */
  openMain?: boolean;
}

export const DEFAULT_MODEL_CHOICE: ModelChoice = {
  model: "flash",
  reasoning: "high",
};

// ---- DEV-ONLY eval bridge (devtest Cargo feature) -------------------------

/** DOM op the dev TestHook performs on a `test_dom` round-trip. Mirrors the
 *  ops handled in src/components/devtest/test-hook.tsx. */
export type DevtestDomOp =
  | "find"
  | "click"
  | "type"
  | "getText"
  | "eval"
  | "dump";

export interface DevtestDomArgs {
  selector?: string;
  text?: string;
  js?: string;
}

// ---- Auto-archive ----------------------------------------------------------

/** Unit for the auto-archive idle threshold. */
export type AutoArchiveUnit = "hours" | "days";

/** Settings for auto-archiving idle conversations. When enabled, cetus archives
 *  any conversation left untouched longer than `value` `unit`s. Mirrors the Rust
 *  `AutoArchiveSettings` (backend/src/auto_archive.rs). */
export interface AutoArchiveSettings {
  /** Master switch. Default OFF — opt-in. */
  enabled: boolean;
  /** Idle threshold amount, in `unit`s. */
  value: number;
  /** Unit for `value`. */
  unit: AutoArchiveUnit;
  /** Auto-delete switch for archived chats. Default OFF — independent of
   *  `enabled`, so hand-archived chats can be pruned without auto-archiving. */
  deleteEnabled: boolean;
  /** How long a chat may sit in the archive before it's permanently deleted,
   *  in `deleteUnit`s. */
  deleteValue: number;
  /** Unit for `deleteValue`. */
  deleteUnit: AutoArchiveUnit;
}

/** Default OFF — auto-archive / auto-delete only run once the user turns them on. */
export const DEFAULT_AUTO_ARCHIVE_SETTINGS: AutoArchiveSettings = {
  enabled: false,
  value: 30,
  unit: "days",
  deleteEnabled: false,
  deleteValue: 7,
  deleteUnit: "days",
};

// ---- Slash commands -------------------------------------------------------

/** A user-defined slash command — a reusable prompt snippet triggered by typing
 *  `/<name>` in the composer. Picking one expands `/<name>` to `prompt`; it never
 *  reaches the agent as a command. Mirrors the Rust `SlashCommand`
 *  (backend/src/slash_commands.rs). */
export interface SlashCommand {
  id: string;
  /** The bare trigger, no leading `/`. */
  name: string;
  description: string;
  /** Text inserted into the composer when the command is picked. */
  prompt: string;
  createdAt: number;
  updatedAt: number;
}

/** The fields the editor sends to upsert a command. `id` present → edit; absent
 *  → create. Mirrors the Rust `SlashCommandInput`. */
export interface SlashCommandInput {
  id?: string;
  name: string;
  description: string;
  prompt: string;
}

/** Human-in-the-loop review lifecycle for a conversation. "pending" parks the
 *  card in the board's "Needs review" column (set by the request_review tool);
 *  the board's actions move it to "approved" or back to "none". */
export type ReviewState = "none" | "pending" | "approved" | "changes_requested";

/** Persisted turn lifecycle for CLI-backend conversations. "interrupted" means
 *  the last turn was cut down without settling (app quit / update restart /
 *  crash) — the chat offers to resume it. pi conversations stay "idle". */
export type RunState = "idle" | "running" | "aborted" | "interrupted";

export interface Conversation {
  id: string;
  title: string;
  sessionFile: string;
  /** Absolute path used as pi's cwd for this conversation. */
  workspaceDir: string;
  /** Coding-agent backend: "pi" (default) | "claude-code" | "codex". */
  backend?: string;
  /** Model override for CLI backends (claude --model / codex -m); empty →
   *  the CLI's own default. Unused for pi. */
  cliModel?: string;
  /** Reasoning-effort override for CLI backends; empty → the CLI's default. */
  cliEffort?: string;
  model: ModelChoice;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
  /** When a run finished that the user hasn't looked at since — the sidebar's
   *  unread dot, persisted so it survives a restart and so auto-archive can skip
   *  chats with unseen output. null once the chat is opened. */
  unreadAt?: number | null;
  /** When the user pinned this chat within its workspace group — pinned chats
   *  sort first in the sidebar (newest pin on top). null/absent = unpinned. */
  pinnedAt?: number | null;
  /** Set when an Owner run minted this conversation. Those live on the
   *  Owners page only; the main chat lists leave them out. */
  ownerId?: string | null;
  /** Set when an automation firing minted this conversation (the automation's
   *  id); null for user-started chats. Lets the UI badge automation runs. */
  sourceAutomationId: string | null;
  /** Set when this conversation is one candidate of a parallel-solutions task —
   *  shared by all siblings so the board can cluster them into one review card.
   *  null for ordinary conversations. */
  parallelGroupId: string | null;
  /** 0-based position within the parallel group (maps to a SOLUTION_VARIANT).
   *  null for ordinary conversations. */
  solutionIndex: number | null;
  /** Human-in-the-loop review state. "pending" → the board's "Needs review"
   *  column; defaults to "none". */
  reviewState: ReviewState;
  /** Persisted turn lifecycle; "interrupted" drives the resume banner. */
  runState?: RunState;
  /** Set on chats that live on another paired Mac (see lib/remote-hosts);
   *  their `id` and `workspaceDir` are namespaced `rh:<hostId>:…`. */
  hostId?: string;
}

// pi message types we actually render. AgentMessage in pi can carry many roles;
// we keep this loose and rely on `role` + `content` shape.
export type AssistantTextPhase = "commentary" | "final_answer";

export type PiContentBlock =
  | { type: "text"; text: string; phase?: AssistantTextPhase }
  | { type: "thinking"; thinking: string; signature?: string }
  // pi-ai's content-level tool call has type="toolCall" and field "arguments"
  // (not "tool_use" / "input"). Matters for inflating historical messages.
  | { type: "toolCall"; id: string; name: string; arguments: Record<string, unknown> }
  | { type: "image"; data: string; mimeType: string };

export interface PiMessage {
  id?: string;
  // pi-ai roles include "toolResult" (one message per tool execution) — not
  // a generic "tool" role with nested tool_result content blocks.
  // "custom" carries extension-emitted breadcrumbs (e.g. vision_describe) and
  // never goes to the model — it's purely UI.
  role: "user" | "assistant" | "system" | "toolResult" | "custom";
  content: PiContentBlock[] | string;
  // toolResult messages carry these at the top level instead of in content
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  details?: unknown;
  // custom messages: extension-defined discriminator (e.g. "vision_describe").
  customType?: string;
  display?: boolean;
  // pi-specific extras pass through
  [k: string]: unknown;
}

// Streaming event types we care about (subset of pi RPC events).
export type PiEvent =
  | { type: "agent_start" }
  // `agent_end` closes ONE low-level run. pi may still continue on its own —
  // auto-retry after a transient provider error, auto-compaction, or a queued
  // follow-up — and says so with `willRetry`. `agent_settled` is the
  // authoritative "pi will not continue by itself" signal (pi ≥ 0.80.4); the
  // CLI backends (claude-code / codex) synthesize it right after `agent_end`
  // so every runtime settles through the same event.
  | { type: "agent_end"; messages: PiMessage[]; willRetry?: boolean }
  | { type: "agent_settled" }
  | { type: "turn_start" }
  | { type: "turn_end"; message: PiMessage; toolResults: unknown[] }
  | { type: "message_start"; message: PiMessage }
  | { type: "message_end"; message: PiMessage }
  | {
      type: "message_update";
      message: PiMessage;
      assistantMessageEvent: AssistantMessageEvent;
    }
  | { type: "tool_execution_start"; toolCallId: string; toolName: string; args: unknown }
  | {
      type: "tool_execution_update";
      toolCallId: string;
      toolName: string;
      args: unknown;
      partialResult: { content: PiContentBlock[]; details?: unknown };
    }
  | {
      type: "tool_execution_delta";
      toolCallId: string;
      delta: string;
      totalBytes: number;
      truncated: boolean;
    }
  | {
      type: "tool_execution_end";
      toolCallId: string;
      toolName: string;
      result: { content: PiContentBlock[]; details?: unknown };
      isError: boolean;
    }
  | { type: "queue_update"; steering: string[]; followUp: string[] }
  | { type: "compaction_start"; reason: string }
  | { type: "compaction_end"; reason: string; aborted: boolean }
  | { type: "auto_retry_start"; attempt: number; maxAttempts: number; delayMs: number; errorMessage?: string }
  | { type: "auto_retry_end"; success: boolean; attempt: number }
  | { type: "extension_error"; extensionPath: string; event: string; error: string };

export type AssistantMessageEvent =
  | { type: "start" }
  | { type: "text_start"; contentIndex: number; phase?: AssistantTextPhase }
  | { type: "text_delta"; contentIndex: number; delta: string }
  | { type: "text_end"; contentIndex: number; content: string; phase?: AssistantTextPhase }
  | { type: "thinking_start"; contentIndex: number }
  | { type: "thinking_delta"; contentIndex: number; delta: string }
  | { type: "thinking_end"; contentIndex: number; content: string }
  // toolcall_start carries no id/name — those arrive on toolcall_end.
  | { type: "toolcall_start"; contentIndex: number }
  | { type: "toolcall_delta"; contentIndex: number; delta: string }
  | { type: "toolcall_end"; contentIndex: number; toolCall: { id: string; name: string; arguments: Record<string, unknown> } }
  | { type: "done"; reason: "stop" | "length" | "toolUse" }
  | { type: "error"; reason: "aborted" | "error"; message?: string };

// Automations: a saved prompt that fires on a schedule. Mirrors the Rust
// `Automation` / `AutomationSchedule` in backend/src/automation.rs.
export type AutomationSchedule =
  // One-shot at an absolute epoch-ms instant.
  | { kind: "once"; atMs: number }
  // Fixed interval, re-anchored to "now" after each run.
  | { kind: "interval"; everyMinutes: number }
  // Local wall-clock "HH:MM" on the given weekdays (0=Sun..6=Sat; empty = daily).
  | { kind: "daily"; time: string; weekdays: number[] }
  // Standard 5-field cron expression, evaluated in local time.
  | { kind: "cron"; expr: string };

export interface Automation {
  id: string;
  name: string;
  prompt: string;
  workspaceDir: string;
  model: ModelChoice;
  schedule: AutomationSchedule;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
  nextRunAt: number | null;
  lastRunAt: number | null;
  lastConversationId: string | null;
  lastStatus: string | null;
  lastError: string | null;
  runCount: number;
  /** Coding-agent runtime fired runs use: "pi" (default) | "claude-code" |
   *  "codex". */
  backend?: BackendId;
  /** Model override for CLI backends; empty → the CLI's own default. */
  cliModel?: string;
  /** Reasoning-effort override for CLI backends; empty → the CLI's default. */
  cliEffort?: string;
  /** Set when this automation is one of an Owner's schedules. */
  ownerId?: string | null;
  /** Set when this owner schedule is a monitor. */
  monitor?: OwnerMonitor | null;
  /** Owner run kind for owner schedules: "work" | "review" | "followup" | "monitor". */
  runKind?: string;
}

// ---- Owners (mirrors backend/src/owner.rs) ---------------------------------

export type OwnerStatus = "onboarding" | "active" | "paused";
export type OwnerAutonomy = "draft" | "ask" | "auto";
export type OwnerRunKind =
  | "onboard"
  | "work"
  | "review"
  | "followup"
  | "monitor"
  | "message"
  | "inbox";

export interface OwnerWorkspace {
  dir: string;
  role: string;
}

export interface OwnerReport {
  summary: string;
  progressed: boolean;
  metrics: Record<string, number>;
  next: string;
  at: number;
}

export interface Owner {
  id: string;
  name: string;
  goal: string;
  homeDir: string;
  status: OwnerStatus;
  autonomy: OwnerAutonomy;
  maxRunsPerDay: number;
  model: ModelChoice;
  backend: BackendId;
  cliModel: string;
  cliEffort: string;
  createdAt: number;
  updatedAt: number;
  activatedAt: number | null;
  lastRunAt: number | null;
  lastConversationId: string | null;
  runCount: number;
  stallCount: number;
  lastReport: OwnerReport | null;
  // Derived (OwnerView)
  workspaces: OwnerWorkspace[];
  openInbox: number;
  nextRunAt: number | null;
  runsToday: number;
  stalled: boolean;
}

export interface OwnerInput {
  name: string;
  goal: string;
  workspaces: OwnerWorkspace[];
  homeDir?: string | null;
  autonomy: OwnerAutonomy;
  maxRunsPerDay: number;
  model?: ModelChoice;
  backend: BackendId;
  cliModel: string;
  cliEffort: string;
  skipOnboarding?: boolean;
}

export type OwnerPatch = Partial<
  Pick<
    Owner,
    | "name"
    | "goal"
    | "autonomy"
    | "maxRunsPerDay"
    | "model"
    | "backend"
    | "cliModel"
    | "cliEffort"
  >
>;

export type OwnerInboxKind = "question" | "approval" | "blocker" | "charter";
export type OwnerInboxStatus =
  | "open"
  | "approved"
  | "rejected"
  | "answered"
  | "dismissed";

export interface OwnerInboxItem {
  id: string;
  ownerId: string;
  kind: OwnerInboxKind;
  title: string;
  body: string;
  payload: unknown;
  status: OwnerInboxStatus;
  response: string | null;
  conversationId: string | null;
  createdAt: number;
  resolvedAt: number | null;
  deliveredAt: number | null;
}

export interface OwnerRun {
  conversationId: string;
  ownerId: string;
  kind: OwnerRunKind;
  automationId: string | null;
  startedAt: number;
  report: OwnerReport | null;
  title: string | null;
}

export interface OwnerMetricPoint {
  ts: number;
  name: string;
  value: number;
}

/** A check that runs on a schedule without a model, and starts a run only when
 *  it has something new to report. */
export interface OwnerMonitor {
  command: string;
  checkedAt: number | null;
  wokeAt: number | null;
  failures: number;
  error: string | null;
}

export interface OwnerScheduleInput {
  name: string;
  note: string;
  kind: "work" | "review" | "followup" | "monitor";
  schedule: AutomationSchedule;
  workspaceDir?: string | null;
  /** Shell command that makes this a monitor. */
  check?: string | null;
}

/** Create/update payload. Server derives run-state + next-run. */
export interface AutomationInput {
  name: string;
  prompt: string;
  workspaceDir: string | null;
  model: ModelChoice;
  schedule: AutomationSchedule;
  enabled: boolean;
  /** "pi" | "claude-code" | "codex" (defaults to "pi" server-side). */
  backend: BackendId;
  /** Model override for CLI backends; "" → the CLI's own default. */
  cliModel: string;
  /** Reasoning-effort override for CLI backends; "" → the CLI's default. */
  cliEffort: string;
}

// Backend lifecycle events (emitted by our Rust code, not pi).
// `pi_event.event` is forwarded verbatim — could be a PiEvent above or an
// ExtensionUIRequest (below); discriminate by `type`.
export type AppEvent =
  | { type: "pi_ready"; conversationId?: string }
  | { type: "pi_exited"; conversationId?: string; code: number | null }
  | { type: "pi_error"; conversationId?: string; message: string }
  | { type: "pi_event"; conversationId?: string; event: PiEvent | ExtensionUIRequest }
  // Emitted when a conversation row changes out-of-band (async auto-titling).
  | { type: "conversation_updated"; conversation: Conversation }
  // A conversation was permanently deleted out-of-band (auto-delete sweep over
  // archived chats). Drop it from every list.
  | { type: "conversation_deleted"; id: string }
  // A chat was read on the phone: clear its unread dot.
  | { type: "conversation_read"; id: string }
  // An automation's state advanced (next-run computed, toggled, run recorded).
  | { type: "automation_updated"; automation: Automation }
  // An automation was deleted out-of-band (e.g. via the control socket).
  | { type: "automation_deleted"; id: string }
  // An automation fired and minted a conversation.
  | { type: "automation_fired"; automation: Automation; conversation: Conversation }
  // Owners (see backend/src/owner_api.rs).
  | { type: "owner_updated"; owner: Owner }
  | { type: "owner_deleted"; id: string }
  | { type: "owner_inbox_updated"; item: OwnerInboxItem }
  | { type: "owner_inbox_added"; item: OwnerInboxItem; ownerName: string }
  | {
      type: "owner_run_started";
      ownerId: string;
      conversation: Conversation;
      prompt: string;
    }
  // Desktop sidebar workspaces changed — remote surfaces refresh their folder list.
  | { type: "workspaces_updated" }
  // A coordinator's thread tool (coordinator-tools extension) is asking the
  // frontend, which owns sessions, to start / message / list / read / stop one
  // of its threads. Answered with extensionUiRespond({ value }).
  | {
      type: "coordinator_tool_request";
      conversationId: string;
      requestId: string;
      params: Record<string, unknown> | null;
    };

/** Which list a conversation belongs to. */
export type ConversationPlacement = "chat" | "threads";

/** Which conversation coordinates each folder, and which threads it started.
 *  Mirrors backend/src/coordinator.rs. */
export interface CoordinatorRegistry {
  /** Folder → coordinator conversation id. */
  coordinators: Record<string, string>;
  /** Thread conversation id → the conversation that started it (a coordinator,
   *  or any session that ran `cetus thread start`). */
  threads: Record<string, string>;
  /** Coordinators their folder has since replaced. */
  retired?: string[];
  /** Conversation id → the list the user put it in. */
  placement?: Record<string, ConversationPlacement>;
}

// Extension UI sub-protocol (pi RPC docs: "Extension UI Protocol").
// pi sends these on stdout to ask the client for user interaction.
// Dialog methods expect a matching `extension_ui_response`; fire-and-forget
// methods do not.
export type ExtensionUIRequest =
  | { type: "extension_ui_request"; id: string; method: "select"; title: string; options: string[]; timeout?: number }
  | { type: "extension_ui_request"; id: string; method: "confirm"; title: string; message?: string; timeout?: number }
  | { type: "extension_ui_request"; id: string; method: "input"; title: string; placeholder?: string; timeout?: number }
  | { type: "extension_ui_request"; id: string; method: "editor"; title: string; prefill?: string; timeout?: number }
  | { type: "extension_ui_request"; id: string; method: "notify"; message: string; notifyType?: "info" | "warning" | "error" }
  | { type: "extension_ui_request"; id: string; method: "setStatus"; statusKey: string; statusText?: string }
  | { type: "extension_ui_request"; id: string; method: "setWidget"; widgetKey: string; widgetLines?: string[]; widgetPlacement?: "aboveEditor" | "belowEditor" }
  | { type: "extension_ui_request"; id: string; method: "setTitle"; title: string }
  | { type: "extension_ui_request"; id: string; method: "set_editor_text"; text: string };

/** Per-method response body (no `type`, no `id` — those are added by Rust). */
export type ExtensionUIResponseBody =
  | { value: string } // select / input / editor
  | { confirmed: boolean } // confirm
  | { cancelled: true }; // any dialog dismissal

// Internal render state ----------------------------------------------------

export type RenderedBlock =
  // `mentions`: labels of the `@label` tokens a user prompt carried (from its
  // stripped <cetus-mentions> block) so the bubble can draw them as pills.
  | { kind: "text"; text: string; streaming?: boolean; mentions?: string[]; phase?: AssistantTextPhase }
  | { kind: "thinking"; text: string; streaming?: boolean }
  // Local-only block for image previews on user messages. Persisted nowhere;
  // pi never sees this kind — actual image bytes are forwarded to the agent
  // via send_prompt's `images` argument (pi-ai ImageContent).
  | { kind: "image"; dataUrl: string; name?: string }
  // Local-only chip for a non-image attachment (docx/xlsx/pdf/…). The bytes are
  // written to disk (save_attachment) and the agent reads them via local file-reading;
  // this block only renders the filename in the bubble.
  | { kind: "file"; name: string; path: string; mimeType: string; sizeBytes: number }
  // Extension breadcrumb (custom message). Currently produced by vision-bridge
  // to surface "Gemini described N images" inline in the conversation.
  | { kind: "custom"; customType: string; text: string; details?: unknown }
  | {
      kind: "tool_use";
      id: string;
      name: string;
      args: unknown;
      // null until result arrives. `details` carries structured tool output
      // (e.g. send_artifact's path/mime) — distinct from `content` which is
      // the model-visible text.
      result: { content: PiContentBlock[]; details?: unknown; isError: boolean } | null;
      streaming?: boolean;
    };

/** Result of a local `!` bash-mode command (run_bash). Mirrors the Rust
 *  BashResult; rendered inline by BashCard. */
export interface BashResult {
  stdout: string;
  stderr: string;
  /** Process exit code; -1 when killed by signal or the timeout. */
  exitCode: number;
  timedOut: boolean;
  /** Directory the command actually ran in. */
  cwd: string;
}

export interface WorkspaceFileEntry {
  name: string;
  path: string;
  relativePath: string;
  isDir: boolean;
  isIgnored: boolean;
  gitStatus: "modified" | "added" | "deleted" | "renamed" | "untracked" | "conflict" | "ignored" | null;
  isSymlink: boolean;
  symlinkTarget: string | null;
  sizeBytes: number | null;
  modifiedMs: number | null;
}

export interface WorkspaceDirectoryListing {
  entries: WorkspaceFileEntry[];
  truncated: boolean;
  isRemote: boolean;
}

export interface WorkspaceTextPreview {
  text: string;
  truncated: boolean;
  totalBytes: number;
}

export interface RenderedMessage {
  // Stable client-side id; for user messages we synthesize one.
  key: string;
  role: "user" | "assistant" | "tool" | "system" | "custom";
  blocks: RenderedBlock[];
  createdAt: number;
}
