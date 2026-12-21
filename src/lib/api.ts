"use client";
import { invoke } from "@/lib/host/core";
import { listen, type UnlistenFn } from "@/lib/host/event";
import {
  isRemote,
  listenRemoteEvents,
  remoteApi,
  remoteUnsupported,
} from "@/lib/remote-hosts";
import type {
  AppEvent,
  AutoArchiveSettings,
  Automation,
  AutomationInput,
  Owner,
  OwnerInboxItem,
  OwnerInput,
  OwnerMetricPoint,
  OwnerPatch,
  OwnerRun,
  OwnerRunKind,
  OwnerScheduleInput,
  OwnerWorkspace,
  BackendId,
  BashResult,
  Conversation,
  ConversationPlacement,
  CoordinatorRegistry,
  CustomProvider,
  CustomProviderView,
  ExtensionUIResponseBody,
  ModelChoice,
  PiEvent,
  PiMessage,
  SlashCommand,
  SlashCommandInput,
  QuickLaunchPayload,
  QuickScreenshot,
  QuickSettings,
  ReviewState,
  UpdateDownloadProgress,
  UpdateMeta,
  WorkspaceFileEntry,
  WorkspaceDirectoryListing,
  WorkspaceTextPreview,
  WorktreeInfo,
  CliAgentSettings,
  CliSlashCommand,
  CliDefaults,
  DevtestDomOp,
  DevtestDomArgs,
} from "./types";

// --- Screen-context collection (Rewind-like) types -------------------------

export type { CustomProvider, CustomProviderView } from "@/lib/types";

export interface CaptureSettings {
  enabled: boolean;
  /** Fallback-timer cadence; event triggers (commit/switch/typing) fire on their own. */
  intervalSeconds: number;
  excludedApps: string[];
  /** How long text entries (OCR + FTS row) live. */
  retentionDays: number;
  /** How long the pixels (full frame + thumbnail) live; 0 = as long as the row. */
  frameRetentionDays: number;
  ocrEnabled: boolean;
}

export interface CaptureStats {
  enabled: boolean;
  count: number;
}

export interface ConversationSearchHit {
  conversation: Conversation;
  /** Body window around the first hit; empty for a title-only match. */
  snippet: string;
}

export interface Screenshot {
  id: string;
  ts: number;
  appName: string | null;
  windowTitle: string | null;
  /** Empty string when the frame's pixels were pruned (text-only entry). */
  filePath: string;
  /** Small JPEG variant for grid/palette previews; null for pre-thumbnail
   *  frames (render filePath as the fallback). */
  thumbPath: string | null;
  phash: number | null;
  bytes: number;
  ocrText: string | null;
  /** Why the frame was kept: "commit" | "switch" | "typing" | "interval";
   *  null for frames captured before event-driven triggers existed. */
  trigger: string | null;
}

// --- Ambient text context (Littlebird-like AX collector) types --------------

export interface AmbientSettings {
  enabled: boolean;
  intervalSeconds: number;
  excludedApps: string[];
  retentionDays: number;
}

export interface AmbientStats {
  enabled: boolean;
  count: number;
}

export interface AmbientEntry {
  id: string;
  ts: number;
  appName: string | null;
  bundleId: string | null;
  windowTitle: string | null;
  url: string | null;
  pageTitle: string | null;
  text: string;
  textHash: number | null;
}

export interface RemoteSettings {
  enabled: boolean;
  /** Hold off system idle sleep while remote access is on. */
  keepAwake: boolean;
  port: number;
  accessUrl: string;
  pairingUrl: string;
  pairingQrSvg: string;
  tailscaleReady: boolean;
  tailscaleMessage: string;
  /** `cetus://pair#…` for the iOS app (one-time, 15 min), and its QR. */
  appPairingLink: string;
  appPairingQrSvg: string;
  devices: RemoteDevice[];
  relay: { url: string; connected: boolean; error: string | null };
  /** Direct connections from the local network (another Mac on the same
   *  Wi-Fi skips the relay). */
  lanEnabled: boolean;
  lanUrls: string[];
}

export interface RemoteDevice {
  id: string;
  name: string;
  pairedAt: number;
  lastSeenAt: number;
  online: boolean;
}

// --- Commands --------------------------------------------------------------

/** File browsing isn't carried over to other Macs (yet). */
const NO_LISTING: WorkspaceDirectoryListing = { entries: [], truncated: false, isRemote: true };

export const api = {
  webviewHeartbeat: (sequence: number) =>
    invoke<number>("webview_heartbeat", { sequence }),
  wakeMainWebview: () => invoke<void>("wake_main_webview"),
  /** This Mac's chats plus every paired Mac's (see lib/remote-hosts). */
  listConversations: async (includeArchived = false) => {
    const [local, remote] = await Promise.all([
      invoke<Conversation[]>("list_conversations", { includeArchived }),
      remoteApi.listAll(includeArchived).catch(() => [] as Conversation[]),
    ]);
    return remote.length ? [...local, ...remote] : local;
  },
  newConversation: (workspaceDir?: string, model?: ModelChoice) =>
    isRemote(workspaceDir)
      ? remoteApi.create(workspaceDir!)
      : invoke<Conversation>("new_conversation", {
          workspaceDir: workspaceDir ?? null,
          model: model ?? null,
        }),
  forkConversation: (id: string, messageId?: string | null, messageIndex?: number | null) =>
    isRemote(id)
      ? remoteUnsupported()
      : invoke<{ conversation: Conversation; messages: PiMessage[] }>("fork_conversation", {
          id,
          messageId: messageId ?? null,
          messageIndex: messageIndex ?? null,
        }),
  switchConversation: (id: string) =>
    isRemote(id)
      ? remoteApi.open(id)
      : invoke<{ conversation: Conversation; messages: PiMessage[] }>("switch_conversation", { id }),
  /** Opening prompt + latest reply per id, read from the transcript without
   *  switching to or spawning anything. */
  conversationSummaries: async (
    ids: string[],
  ): Promise<Record<string, { firstPrompt: string | null; lastReply: string | null }>> => {
    const local = ids.filter((id) => !isRemote(id));
    const remote = ids.filter(isRemote);
    const [a, b] = await Promise.all([
      local.length
        ? invoke<Record<string, { firstPrompt: string | null; lastReply: string | null }>>(
            "conversation_summaries",
            { ids: local },
          )
        : {},
      remote.length ? remoteApi.summaries(remote) : {},
    ]);
    return { ...a, ...b };
  },
  setActiveConversation: (id: string | null) =>
    isRemote(id)
      ? invoke<void>("set_active_conversation", { id: null })
      : invoke<void>("set_active_conversation", { id }),
  archiveConversation: (id: string, archive: boolean) =>
    isRemote(id)
      ? remoteApi.update(id, { archived: archive })
      : invoke<Conversation>("archive_conversation", { id, archive }),
  /** Persist the sidebar's unread dot so it survives a restart and auto-archive
   *  can skip chats whose finished run hasn't been read. */
  setConversationUnread: (id: string, unread: boolean) =>
    isRemote(id)
      ? remoteApi.update(id, { unread }).then(() => {})
      : invoke<void>("set_conversation_unread", { id, unread }),
  /** Pin/unpin a chat within its workspace group — the sidebar sorts pinned
   *  chats first. Persisted so pins survive a restart. */
  setConversationPinned: (id: string, pinned: boolean) =>
    isRemote(id)
      ? remoteApi.update(id, { pinned }).then(() => {})
      : invoke<void>("set_conversation_pinned", { id, pinned }),
  /** Set the human-in-the-loop review state; returns the updated row. */
  setReviewState: (id: string, state: ReviewState) =>
    isRemote(id)
      ? remoteApi.update(id, { reviewState: state })
      : invoke<Conversation>("set_review_state", { id, stateValue: state }),
  /** Read a single conversation row (for the backend picker's current value). */
  getConversation: (id: string) =>
    isRemote(id)
      ? remoteApi.get(id)
      : invoke<Conversation | null>("get_conversation", { id }),
  /** Switch the coding-agent backend for a conversation:
   *  "pi" | "claude-code" | "codex". The next send_prompt routes accordingly. */
  setConversationBackend: (id: string, backend: string) =>
    isRemote(id)
      ? remoteApi.update(id, { backend }).then(() => {})
      : invoke<void>("set_conversation_backend", { id, backend }),
  /** Set a CLI-backend conversation's model + reasoning-effort overrides
   *  (claude --model/--effort / codex -m + model_reasoning_effort); "" restores
   *  the CLI's own defaults. Applies from the next turn. */
  setConversationCliModel: (id: string, model: string, effort: string) =>
    isRemote(id)
      ? remoteApi.update(id, { cliModel: model, cliEffort: effort }).then(() => {})
      : invoke<void>("set_conversation_cli_model", { id, model, effort }),
  getRemoteSettings: () => invoke<RemoteSettings>("get_remote_settings"),
  setRemoteEnabled: (enabled: boolean) =>
    invoke<RemoteSettings>("set_remote_enabled", { enabled }),
  setRemoteKeepAwake: (enabled: boolean) =>
    invoke<RemoteSettings>("set_remote_keep_awake", { enabled }),
  rotateRemoteAccess: () => invoke<RemoteSettings>("rotate_remote_access"),
  setRemoteLanEnabled: (enabled: boolean) =>
    invoke<RemoteSettings>("set_remote_lan_enabled", { enabled }),
  /** Forget a paired iPhone; its live session drops immediately. */
  revokeRemoteDevice: (id: string) =>
    invoke<RemoteSettings>("revoke_remote_device", { id }),
  /** Worktree path + branch of a CLI-backend conversation (null for pi
   *  conversations and non-git workspaces). */
  conversationWorktree: (id: string) =>
    isRemote(id)
      ? Promise.resolve(null)
      : invoke<WorktreeInfo | null>("conversation_worktree", { id }),
  /** Branch checked out in a local workspace; null for non-git/remote dirs. */
  workspaceGitBranch: (workspaceDir: string) =>
    isRemote(workspaceDir)
      ? Promise.resolve(null)
      : invoke<string | null>("workspace_git_branch", { workspaceDir }),
  /** A git workspace's own avatar: an icon file in the repo (path), else its
   *  GitHub owner's avatar (url); null for non-git/remote dirs. */
  workspaceRepoIcon: (workspaceDir: string) =>
    isRemote(workspaceDir) ? Promise.resolve(null) : invoke<{ path: string | null; url: string | null } | null>(
      "workspace_repo_icon",
      { workspaceDir },
    ),
  /** The CLI's own configured defaults (model / effort / codex model catalog),
   *  read from the vendor config on disk — lets the tuning menu echo what
   *  "Default" resolves to. */
  getCliDefaults: (backend: string) =>
    invoke<CliDefaults>("get_cli_defaults", { backend }),
  getCliAgentSettings: () => invoke<CliAgentSettings>("get_cli_agent_settings"),
  setCliAgentSettings: (settings: CliAgentSettings) =>
    invoke<void>("set_cli_agent_settings", { settings }),
  /** Answer a blocking CLI-host request. Claude responses use the stream-json
   *  permission shape; Codex responses are reverse JSON-RPC results. */
  cliControlRespond: (
    id: string,
    requestId: string | number,
    response: unknown,
    source?: "claude-code" | "codex" | "acp" | "dsh",
    installPluginId?: string,
  ) => isRemote(id) ? remoteApi.control(id, requestId, response, source) : invoke<void>("cli_control_respond", {
    id,
    requestId,
    response,
    source: source ?? null,
    installPluginId: installPluginId ?? null,
  }),
  deleteConversation: (id: string) =>
    isRemote(id)
      ? remoteApi.call(id, "conversations.delete").then(() => {})
      : invoke<void>("delete_conversation", { id }),
  renameConversation: (id: string, title: string) =>
    isRemote(id)
      ? remoteApi.update(id, { title })
      : invoke<Conversation>("rename_conversation", { id, title }),
  sendPrompt: (
    id: string,
    message: string,
    images?: { type: "image"; data: string; mimeType: string }[],
  ) =>
    isRemote(id) ? remoteApi.send(id, message, images) : invoke<void>("send_prompt", {
      id,
      message,
      images: images && images.length ? images : null,
    }),
  compactConversation: (id: string) =>
    isRemote(id)
      ? remoteApi.call(id, "conversations.compact").then(() => {})
      : invoke<void>("compact_conversation", { id }),
  abort: (id: string) =>
    isRemote(id)
      ? remoteApi.call(id, "conversations.abort").then(() => {})
      : invoke<void>("abort", { id }),
  /** Dismiss a conversation's interrupted-run banner without resuming. */
  clearInterrupted: (id: string) =>
    isRemote(id)
      ? remoteApi.update(id, { interrupted: false }).then(() => {})
      : invoke<void>("clear_interrupted", { id }),
  /** Claim the one-shot auto-resume for an interrupted conversation. True →
   *  send the continuation; false → this interruption already used its
   *  automatic retry, keep the manual Resume banner. */
  claimAutoResume: (id: string) =>
    // The other Mac runs its own resume sweep.
    isRemote(id) ? Promise.resolve(false) : invoke<boolean>("claim_auto_resume", { id }),
  /** Run a one-shot shell command locally (the composer's `!` bash mode) in
   *  `cwd` (defaults to the workspace). Bypasses the agent; the result is
   *  rendered inline in the chat. Rejects only on spawn failure — a non-zero
   *  exit is a normal result in `exitCode`. */
  runBash: (command: string, cwd?: string | null) =>
    isRemote(cwd)
      ? Promise.reject("Shell commands run on this Mac, not on the other one.")
      : invoke<BashResult>("run_bash", { command, cwd: cwd ?? null }),
  terminalStart: (
    sessionId: string,
    cwd: string,
    cols: number,
    rows: number,
  ) =>
    isRemote(cwd)
      ? Promise.reject("The terminal runs on this Mac, so it can't open another Mac's folder.")
      : invoke<void>("terminal_start", { sessionId, cwd, cols, rows }),
  terminalWrite: (sessionId: string, dataBase64: string) =>
    invoke<void>("terminal_write", { sessionId, dataBase64 }),
  terminalResize: (sessionId: string, cols: number, rows: number) =>
    invoke<void>("terminal_resize", { sessionId, cols, rows }),
  terminalStop: (sessionId: string) =>
    invoke<void>("terminal_stop", { sessionId }),
  /** Roll back the last (failed/empty) turn and return the user text to resend
   *  plus the truncated history. See commands::retry_last_turn. */
  retryLastTurn: (id: string) =>
    isRemote(id) ? remoteApi.retry(id) : invoke<{ text: string; messages: PiMessage[] }>("retry_last_turn", { id }),
  /** Persist a non-image attachment to disk; returns its absolute path so the
   *  prompt can reference it for local extraction tools. */
  saveAttachment: (id: string, name: string, data: string) =>
    isRemote(id)
      ? Promise.reject("Only images can be attached to chats on another Mac for now.")
      : invoke<string>("save_attachment", { id, name, data }),
  /** Absolute paths of any files on the clipboard (a Finder file copy). Empty on
   *  a non-file clipboard or off macOS. Used to reference a too-large paste by
   *  its real path instead of inlining its bytes. */
  readClipboardFilePaths: () =>
    invoke<string[]>("read_clipboard_file_paths"),
  piPing: () => invoke<boolean>("pi_ping"),
  defaultWorkspace: () => invoke<string>("default_workspace"),
  pickWorkspaceDir: () => invoke<string | null>("pick_workspace_dir"),
  /** Check folders still exist. Moved ones are migrated (and announced via
   *  `workspace-moved`); missing ones come back as "missing". */
  checkWorkspaceFolders: async (dirs: string[]) => {
    // Another Mac's folders aren't ours to stat.
    const local = dirs.filter((d) => !isRemote(d));
    return local.length
      ? invoke<FolderCheck[]>("check_workspace_folders", { dirs: local })
      : [];
  },
  /** Point a missing folder's chats and automations at its new location. */
  relocateWorkspace: (from: string, to: string) =>
    invoke<void>("relocate_workspace", { from, to }),
  listWorkspaceFiles: (workspaceDir?: string | null) =>
    isRemote(workspaceDir) ? Promise.resolve([] as WorkspaceFileEntry[]) : invoke<WorkspaceFileEntry[]>("list_workspace_files", { workspaceDir: workspaceDir ?? null }),
  listWorkspaceDirectory: (workspaceDir: string, directoryPath?: string | null) =>
    isRemote(workspaceDir) ? Promise.resolve(NO_LISTING) : invoke<WorkspaceDirectoryListing>("list_workspace_directory", {
      workspaceDir,
      directoryPath: directoryPath ?? null,
    }),
  searchWorkspaceFiles: (workspaceDir: string, query: string, includeDirs = false) =>
    isRemote(workspaceDir) ? Promise.resolve(NO_LISTING) : invoke<WorkspaceDirectoryListing>("search_workspace_files", {
      workspaceDir,
      query,
      includeDirs,
    }),
  /** Write a conversation's transcript to disk as Markdown (for `@chat`
   *  mentions) and return where it landed. */
  exportConversationTranscript: (id: string) =>
    isRemote(id) ? remoteUnsupported() : invoke<{ path: string; messageCount: number }>("export_conversation_transcript", { id }),
  createWorkspaceEntry: (workspaceDir: string, parentPath: string, name: string, isDir: boolean) =>
    invoke<string>("create_workspace_entry", { workspaceDir, parentPath, name, isDir }),
  renameWorkspaceEntry: (workspaceDir: string, path: string, newName: string) =>
    invoke<string>("rename_workspace_entry", { workspaceDir, path, newName }),
  trashWorkspaceEntry: (workspaceDir: string, path: string) =>
    invoke<void>("trash_workspace_entry", { workspaceDir, path }),
  readTextFile: (path: string) => invoke<string>("read_text_file", { path }),
  /** Read a dropped path for attachment. `data` is base64 bytes, or null for a
   *  directory or a file past `maxBytes` — see lib/dropped-files.ts. */
  readDroppedFile: (path: string, maxBytes: number) =>
    invoke<{ name: string; sizeBytes: number; isDir: boolean; data: string | null }>(
      "read_dropped_file",
      { path, maxBytes },
    ),
  readWorkspaceTextFile: (workspaceDir: string, path: string) =>
    invoke<WorkspaceTextPreview>("read_workspace_text_file", { workspaceDir, path }),
  writeWorkspaceTextFile: (workspaceDir: string, path: string, text: string, expectedText: string) =>
    invoke<void>("write_workspace_text_file", { workspaceDir, path, text, expectedText }),
  revealInFinder: (path: string) => invoke<void>("reveal_in_finder", { path }),
  /** Open an http(s)/mailto link in the user's default browser. */
  openExternal: (url: string) => invoke<void>("open_external", { url }),
  /** Open an http(s) URL in Cetus's own top-level browser webview window. */
  openBrowserWindow: (url: string) =>
    invoke<void>("open_browser_window", { url }),
  openBrowserPanel: (
    url: string,
    bounds: { x: number; y: number; width: number; height: number },
    labels?: { annotate: string; placeholder: string; cancel: string; send: string },
  ) => invoke<void>("open_browser_panel", { url, bounds, labels: labels ?? null }),
  setBrowserPanelBounds: (bounds: { x: number; y: number; width: number; height: number }) =>
    invoke<void>("set_browser_panel_bounds", { bounds }),
  setBrowserPanelAnnotationMode: (enabled: boolean) =>
    invoke<void>("set_browser_panel_annotation_mode", { enabled }),
  closeBrowserPanel: () => invoke<void>("close_browser_panel"),
  openPath: (path: string) => invoke<void>("open_path", { path }),
  // Sync the native window vibrancy to the app theme ("system" | "light" |
  // "dark"); app-wide on macOS. Best-effort — callers fire-and-forget.
  setThemeAppearance: (preference: string) =>
    invoke<void>("set_theme_appearance", { preference }),
  setWorkspace: (id: string, workspaceDir: string) =>
    isRemote(id) || isRemote(workspaceDir)
      ? remoteUnsupported()
      : invoke<Conversation>("set_workspace", { id, workspaceDir }),
  getModelChoice: (id: string) =>
    isRemote(id)
      ? remoteApi.get(id).then((c) => c!.model)
      : invoke<ModelChoice>("get_model_choice", { id }),
  setModelChoice: (id: string, choice: ModelChoice) =>
    isRemote(id)
      ? remoteApi.update(id, { model: choice })
      : invoke<Conversation>("set_model_choice", { id, choice }),
  extensionUiRespond: (
    conversationId: string,
    id: string,
    payload: ExtensionUIResponseBody,
  ) =>
    isRemote(conversationId)
      ? remoteApi.extensionRespond(conversationId, id, payload)
      : invoke<void>("extension_ui_respond", { conversationId, id, payload }),
  coordinatorRegistry: () =>
    invoke<CoordinatorRegistry>("coordinator_registry"),
  coordinatorRegister: (workspaceDir: string, conversationId: string) =>
    invoke<CoordinatorRegistry>("coordinator_register", {
      workspaceDir,
      conversationId,
    }),
  coordinatorInstructions: () => invoke<string>("coordinator_instructions"),
  setCoordinatorInstructions: (text: string) =>
    invoke<void>("set_coordinator_instructions", { text }),
  coordinatorCliRespond: (requestId: string, value: string) =>
    invoke<void>("coordinator_cli_respond", { requestId, value }),
  coordinatorLinkThread: (threadId: string, coordinatorId: string) =>
    invoke<CoordinatorRegistry>("coordinator_link_thread", {
      threadId,
      coordinatorId,
    }),
  coordinatorPlace: (
    conversationId: string,
    placement: ConversationPlacement,
  ) =>
    invoke<CoordinatorRegistry>("coordinator_place", {
      conversationId,
      placement,
    }),
  listApiKeys: () => invoke<string[]>("list_api_keys"),
  getCliRuntimeStatus: () =>
    invoke<{
      claudeCode: boolean;
      codex: boolean;
      opencode: boolean;
      grok: boolean;
      kimi: boolean;
      antigravity: boolean;
      dsh: boolean;
      /** null = codex not installed; false = installed but no credentials. */
      codexLoggedIn: boolean | null;
    }>("get_cli_runtime_status"),
  /** Sanitized bug-report text: versions, PATH, runtime auth, log tail. */
  exportDiagnostics: () => invoke<string>("export_diagnostics"),
  listApiKeysMasked: () => invoke<Record<string, string>>("list_api_keys_masked"),
  revealApiKey: (provider: string) =>
    invoke<string | null>("reveal_api_key", { provider }),
  setApiKey: (provider: string, key: string) =>
    invoke<void>("set_api_key", { provider, key }),
  deleteApiKey: (provider: string) =>
    invoke<void>("delete_api_key", { provider }),
  /** Custom DeepSeek base URL ("" = stock api.deepseek.com). */
  getDeepseekBaseUrl: () => invoke<string>("get_deepseek_base_url"),
  setDeepseekBaseUrl: (url: string) =>
    invoke<void>("set_deepseek_base_url_cmd", { url }),

  // Automations ------------------------------------------------------------
  listAutomations: () => invoke<Automation[]>("list_automations"),
  createAutomation: (input: AutomationInput) =>
    invoke<Automation>("create_automation", { input }),
  updateAutomation: (id: string, input: AutomationInput) =>
    invoke<Automation>("update_automation", { id, input }),
  deleteAutomation: (id: string) => invoke<void>("delete_automation", { id }),
  setAutomationEnabled: (id: string, enabled: boolean) =>
    invoke<Automation>("set_automation_enabled", { id, enabled }),
  runAutomationNow: (id: string) =>
    invoke<Conversation>("run_automation_now", { id }),

  // Owners -------------------------------------------------------------------
  listOwners: () => invoke<Owner[]>("list_owners"),
  getOwner: (id: string) => invoke<Owner>("get_owner", { id }),
  createOwner: (input: OwnerInput) =>
    invoke<{ owner: Owner; conversation: Conversation | null }>("create_owner", {
      input,
    }),
  updateOwner: (id: string, patch: OwnerPatch) =>
    invoke<Owner>("update_owner", { id, patch }),
  /** Resolves to the home folder, which is kept on disk. */
  deleteOwner: (id: string) => invoke<string>("delete_owner", { id }),
  setOwnerPaused: (id: string, paused: boolean) =>
    invoke<Owner>("set_owner_paused", { id, paused }),
  linkOwnerWorkspace: (id: string, workspace: OwnerWorkspace) =>
    invoke<Owner>("link_owner_workspace", { id, workspace }),
  unlinkOwnerWorkspace: (id: string, dir: string) =>
    invoke<Owner>("unlink_owner_workspace", { id, dir }),
  runOwnerNow: (id: string, kind: OwnerRunKind) =>
    invoke<Conversation>("run_owner_now", { id, kind }),
  messageOwner: (id: string, message: string) =>
    invoke<Conversation>("message_owner", { id, message }),
  listOwnerRuns: (id: string) => invoke<OwnerRun[]>("list_owner_runs", { id }),
  ownerMetrics: (id: string) =>
    invoke<OwnerMetricPoint[]>("owner_metrics", { id }),
  listOwnerSchedules: (id: string) =>
    invoke<Automation[]>("list_owner_schedules", { id }),
  addOwnerSchedule: (id: string, input: OwnerScheduleInput) =>
    invoke<Automation>("add_owner_schedule", { id, input }),
  editOwnerSchedule: (
    id: string,
    scheduleId: string,
    patch: Partial<OwnerScheduleInput> & { enabled?: boolean },
  ) => invoke<Automation>("edit_owner_schedule", { id, scheduleId, patch }),
  removeOwnerSchedule: (id: string, scheduleId: string) =>
    invoke<void>("remove_owner_schedule", { id, scheduleId }),
  listOwnerInbox: (id?: string | null) =>
    invoke<OwnerInboxItem[]>("list_owner_inbox", { id: id ?? null }),
  resolveOwnerInbox: (
    itemId: string,
    decision: "approve" | "reject" | "answer" | "dismiss",
    response?: string | null,
  ) =>
    invoke<OwnerInboxItem>("resolve_owner_inbox", {
      itemId,
      decision,
      response: response ?? null,
    }),
  readOwnerFile: (id: string, name: string) =>
    invoke<string>("read_owner_file", { id, name }),
  writeOwnerFile: (id: string, name: string, text: string) =>
    invoke<void>("write_owner_file", { id, name, text }),

  // Mirror the resolved UI locale into the backend so it can anchor the
  // conversation system prompt to a concrete reply language. Fire-and-forget.
  setUiLocale: (locale: string) => invoke<void>("set_ui_locale", { locale }),

  // Custom model providers (Settings -> Models) ----------------------------
  listCustomProviders: () =>
    invoke<CustomProviderView[]>("list_custom_providers"),
  /** apiKey: undefined = keep stored key; "" = delete it; else replace. */
  upsertCustomProvider: (provider: CustomProvider, apiKey?: string) =>
    invoke<CustomProvider>("upsert_custom_provider", { provider, apiKey }),
  deleteCustomProvider: (id: string) =>
    invoke<void>("delete_custom_provider", { id }),

  // Auto-archive (idle-time conversation archiving) -----------------------
  getAutoArchiveSettings: () =>
    invoke<AutoArchiveSettings>("get_auto_archive_settings"),
  setAutoArchiveSettings: (settings: AutoArchiveSettings) =>
    invoke<void>("set_auto_archive_settings", { settings }),

  // Slash commands (local prompt snippets) --------------------------------
  /** All user-defined slash commands, sorted by name. */
  listSlashCommands: () => invoke<SlashCommand[]>("list_slash_commands"),
  /** Last native command/skill catalog reported by a live CLI conversation. */
  getCliCommands: (conversationId: string) =>
    invoke<CliSlashCommand[]>("get_cli_commands", { conversationId }),
  /** Same catalog resolved by probing the runtime, for the new-chat composer
   *  (no conversation yet → no live session to report one). Cached per
   *  runtime + workspace on the Rust side. */
  probeCliCommands: (backend: string, cwd?: string, forceRefresh = false) =>
    invoke<CliSlashCommand[]>("probe_cli_commands", { backend, cwd, forceRefresh }),
  /** Create (no id) or update (with id) a slash command; returns the saved one. */
  upsertSlashCommand: (input: SlashCommandInput) =>
    invoke<SlashCommand>("upsert_slash_command", { input }),
  deleteSlashCommand: (id: string) =>
    invoke<void>("delete_slash_command", { id }),

  // Quick launcher ---------------------------------------------------------
  getQuickSettings: () => invoke<QuickSettings>("get_quick_settings"),
  setQuickSettings: (settings: QuickSettings) =>
    invoke<void>("set_quick_settings", { settings }),

  // Self-update -----------------------------------------------------------
  /** Manually check for an update. Resolves to its metadata, or null if the
   *  app is up to date (always null in dev builds). */
  checkForUpdate: () => invoke<UpdateMeta | null>("check_for_update"),
  /** Download + install the available update (applied on next launch).
   *  Resolves false when a download was already running — nothing new was
   *  started and `update-ready` still reports the running one's completion. */
  installUpdate: () => invoke<boolean>("install_update"),
  /** Progress of the in-flight update download, for surfaces that mount while
   *  one is already running. Null when nothing is downloading. */
  updateDownloadProgress: () =>
    invoke<UpdateDownloadProgress | null>("update_download_progress"),
  /** Remember a version dismissed from the passive toast (no re-prompt until a
   *  newer one ships). */
  ignoreUpdateVersion: (version: string) =>
    invoke<void>("ignore_update_version", { version }),
  /** Version of an already-downloaded update waiting for relaunch, if any. */
  pendingUpdateVersion: () => invoke<string | null>("pending_update_version"),
  /** Version the sidebar should offer "Restart to update" for, if any. Null
   *  while a silent auto-update is still waiting for an idle moment. */
  pendingRestartPrompt: () => invoke<string | null>("pending_restart_prompt"),
  /** Relaunch the app to apply an already-downloaded update. */
  relaunchApp: () => invoke<void>("relaunch_app"),
  /** Hide panel, capture screen, restore panel. For the in-panel toggle. */
  quickRecaptureScreenshot: () =>
    invoke<QuickScreenshot | null>("quick_recapture_screenshot"),
  quickDismiss: () => invoke<void>("quick_dismiss"),
  /** Region-select overlay: capture the given selection (CSS px, top-left
   *  origin within the overlay's screen), or the full screen when null. */
  snipFinish: (rect: { x: number; y: number; w: number; h: number } | null) =>
    invoke<void>("snip_finish", { rect }),
  /** Dismiss the region-select overlay without capturing (Esc). */
  snipCancel: () => invoke<void>("snip_cancel"),
  // Native notification: clicking it routes back as a `notification-activate`
  // event carrying `conversationId` (see notify.rs).
  postNotification: (p: {
    title: string;
    body: string;
    conversationId?: string | null;
    sound?: string;
  }) => invoke<void>("post_notification", p),
  /** Push "finished" to paired iPhones. Called at the same moment as the
   *  desktop banner so both follow one rule (see remote_push.rs). */
  pushFinished: (conversationId: string, body: string) =>
    invoke<void>("push_finished", { conversationId, body }),
  /** Play a notification sound once (the Settings picker's preview). */
  playNotificationSound: (sound: string) =>
    invoke<void>("play_notification_sound", { sound }),
  quickSubmit: (payload: QuickLaunchPayload) =>
    invoke<void>("quick_submit", { payload }),
  /** Report the shared ⌘+/⌘− zoom so the launcher window grows with it. */
  quickSetScale: (scale: number) =>
    invoke<void>("quick_set_scale", { scale }),
  /** Report the launcher's natural content height (CSS px) so the native
   *  window hugs it, growing downward as text/attachments are added. */
  quickSetContentHeight: (height: number) =>
    invoke<void>("quick_set_content_height", { height }),
  accessibilityTrusted: () => invoke<boolean>("accessibility_trusted"),
  requestAccessibility: () => invoke<boolean>("request_accessibility"),
  openAccessibilitySettings: () =>
    invoke<void>("open_accessibility_settings"),
  screenRecordingTrusted: () => invoke<boolean>("screen_recording_trusted"),
  requestScreenRecording: () => invoke<boolean>("request_screen_recording"),
  openScreenRecordingSettings: () =>
    invoke<void>("open_screen_recording_settings"),
  fullDiskAccessTrusted: () => invoke<boolean>("full_disk_access_trusted"),
  openFullDiskAccessSettings: () =>
    invoke<void>("open_full_disk_access_settings"),

  // Screen context (Rewind-like collection) --------------------------------
  getCaptureSettings: () => invoke<CaptureSettings>("get_capture_settings"),
  setCaptureSettings: (settings: CaptureSettings) =>
    invoke<void>("set_capture_settings", { settings }),
  captureStats: () => invoke<CaptureStats>("capture_stats"),
  recentScreenshots: (limit?: number, beforeTs?: number) =>
    invoke<Screenshot[]>("recent_screenshots", {
      limit: limit ?? null,
      beforeTs: beforeTs ?? null,
    }),
  searchScreenshots: (
    query: string,
    sinceTs?: number,
    limit?: number,
    beforeTs?: number,
  ) =>
    invoke<Screenshot[]>("search_screenshots", {
      query,
      sinceTs: sinceTs ?? null,
      limit: limit ?? null,
      beforeTs: beforeTs ?? null,
    }),

  /** Backend FTS over conversation titles + prose (archived included). See
   *  backend/src/search_index.rs. `archived`: true = archived only,
   *  false = active only, undefined = both. */
  searchConversations: (query: string, archived?: boolean, limit?: number) =>
    invoke<ConversationSearchHit[]>("search_conversations", {
      query,
      archived: archived ?? null,
      limit: limit ?? null,
    }),

  // Ambient text context (Littlebird-like AX collector) ---------------------
  getAmbientSettings: () => invoke<AmbientSettings>("get_ambient_settings"),
  setAmbientSettings: (settings: AmbientSettings) =>
    invoke<void>("set_ambient_settings", { settings }),
  ambientStats: () => invoke<AmbientStats>("ambient_stats"),
  recentAmbientContext: (limit?: number, beforeTs?: number) =>
    invoke<AmbientEntry[]>("recent_ambient_context", {
      limit: limit ?? null,
      beforeTs: beforeTs ?? null,
    }),
  searchAmbientContext: (
    query: string,
    sinceTs?: number,
    limit?: number,
    beforeTs?: number,
  ) =>
    invoke<AmbientEntry[]>("search_ambient_context", {
      query,
      sinceTs: sinceTs ?? null,
      limit: limit ?? null,
      beforeTs: beforeTs ?? null,
    }),
  clearAmbientHistory: () => invoke<void>("clear_ambient_history"),
  /** Inner text of the `<context source="cetus-ambient">` fence, or null when
   *  the collector is off / the rolling window is empty. */
  ambientRecentSummary: () => invoke<string | null>("ambient_recent_summary"),

  // DEV-ONLY eval bridge (only registered when the `devtest` Cargo feature is on).
  testEval: (js: string, label?: string) =>
    invoke<void>("test_eval", { js, label: label ?? null }),
  testScreenshot: () => invoke<QuickScreenshot>("test_screenshot"),
  testDom: (op: DevtestDomOp, args?: DevtestDomArgs) =>
    invoke<unknown>("test_dom", {
      op,
      selector: args?.selector ?? null,
      text: args?.text ?? null,
      js: args?.js ?? null,
    }),
};

// --- Events ---------------------------------------------------------------

export async function onAppEvent(handler: (e: AppEvent) => void): Promise<UnlistenFn> {
  // Paired Macs' chats stream on their own channel, already namespaced.
  const [local, remote] = await Promise.all([
    listen<AppEvent>("app-event", (e) => handler(e.payload)),
    listenRemoteEvents(handler).catch(() => () => {}),
  ]);
  return () => {
    local();
    remote();
  };
}

/** Settings saves are broadcast by Rust to every webview so all runtime
 * pickers hide/show ACP agents immediately. */
export async function onCliAgentSettingsChanged(
  handler: (settings: CliAgentSettings) => void,
): Promise<UnlistenFn> {
  return listen<CliAgentSettings>("cli-agent-settings-changed", (e) =>
    handler(e.payload),
  );
}

/** Fired (main window only) when a background check finds an update and
 *  auto-update is off — drives the passive "update available" toast. */
export async function onUpdateAvailable(
  handler: (u: UpdateMeta) => void,
): Promise<UnlistenFn> {
  return listen<UpdateMeta>("update-available", (e) => handler(e.payload));
}

/** Fired once an update has finished downloading (silently in the background,
 *  or via a manual install), and again with `promptRestart` when a silent one
 *  falls back to the sidebar's "Restart to update" button. The package installs
 *  when the app quits or restarts. */
export async function onUpdateReady(
  handler: (u: UpdateMeta) => void,
): Promise<UnlistenFn> {
  return listen<UpdateMeta>("update-ready", (e) => handler(e.payload));
}

export interface FolderCheck {
  dir: string;
  status: "ok" | "moved" | "missing";
  to: string | null;
}

/** Fired after a workspace folder was found at a new path (renamed or moved
 *  on disk) and every stored reference was rewritten to it. */
export async function onWorkspaceMoved(
  handler: (m: { from: string; to: string }) => void,
): Promise<UnlistenFn> {
  return listen<{ from: string; to: string }>("workspace-moved", (e) =>
    handler(e.payload),
  );
}

/** Fired while a native app update is downloading. */
export async function onUpdateDownloadProgress(
  handler: (p: UpdateDownloadProgress) => void,
): Promise<UnlistenFn> {
  return listen<UpdateDownloadProgress>("update-download-progress", (e) =>
    handler(e.payload),
  );
}

export async function onPiEvent(handler: (e: PiEvent) => void): Promise<UnlistenFn> {
  return onAppEvent((evt) => {
    if (evt.type === "pi_event" && evt.event.type !== "extension_ui_request") {
      handler(evt.event as PiEvent);
    }
  });
}
