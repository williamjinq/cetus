export const en = {
  "search.placeholder": "Search settings…",
  "search.clear": "Clear search",
  "search.empty": "No matching settings",

  "appearance.wallpaper.label": "Background image",
  "appearance.wallpaper.description":
    "Choose a local image for the home and chat background. JPG, PNG or WebP, up to 20 MB. Images stay on this device.",
  "appearance.wallpaper.preview": "Chat background preview",
  "appearance.wallpaper.upload": "Upload image",
  "appearance.wallpaper.replace": "Replace image",
  "appearance.wallpaper.remove": "Remove",
  "appearance.wallpaper.saving": "Saving…",
  "appearance.wallpaper.fade": "Fade background",
  "appearance.wallpaper.uploadError":
    "Could not save this image. Choose a valid JPG, PNG or WebP under 20 MB and check available storage.",
  "appearance.wallpaper.saveError":
    "Could not save the background setting. Please try again.",

  "models.model.reasoningHint":
    "Turn on Reasoning for models with an effort knob, then enable the levels your endpoint supports. Each level sends its own name by default — type a token to override (e.g. map cetus's levels onto an endpoint that only knows low/medium/high). Pick the effort format your vendor expects; disabled levels are clamped to the nearest enabled one.",
  "models.model.format": "Format",
  "models.model.reasoning": "Reasoning",
  "nav.models": "Models",
  "models.title": "Models",
  "models.description":
    "Configure your DeepSeek API key (stored in your OS keychain; also powers built-in web search and auto-titling) or add custom OpenAI-compatible providers.",
  "models.deepseek.hint":
    "Stored in your OS keychain. Saving restarts the pi subprocess so the new key takes effect immediately.",
  "models.custom.title": "Custom providers",
  "models.custom.description":
    "Add your own OpenAI-compatible model providers — a base URL, an API key, and model ids. Their models then appear in the chat model picker alongside DeepSeek.",
  "models.empty": "No custom providers yet.",
  "models.add": "Add provider",
  "models.noKey": "No key",
  "models.footnote":
    "Background tasks (auto-titles) use DeepSeek when its key is set, otherwise your first custom provider.",
  "models.name.label": "Name",
  "models.name.placeholder": "OpenRouter, my vLLM box, …",
  "models.baseUrl.label": "Base URL",
  "models.baseUrl.hint":
    "OpenAI-compatible endpoint, without /chat/completions.",
  "models.key.label": "API key",
  "models.key.placeholder": "sk-… (leave empty for local endpoints)",
  "models.key.keepStored": "•••••••• (stored — type to replace)",
  "models.models.label": "Models",
  "models.model.idPlaceholder": "model id",
  "models.model.namePlaceholder": "display name (optional)",
  "models.model.vision": "Vision",
  "models.model.visionHint":
    "Turn on Vision for models that accept images — attachments are sent directly to the model.",
  "models.model.pricingLabel": "Pricing ($/1M tok, optional)",
  "models.model.inputPrice": "Input",
  "models.model.outputPrice": "Output",
  "models.model.cacheReadPrice": "Cached",
  "models.model.add": "Add model",
  // --- Chrome -----------------------------------------------------------
  "page.title": "Settings",

  // --- Section rail -----------------------------------------------------
  "group.general": "General",
  "group.intelligence": "Intelligence",
  "group.inputCapture": "Input & Capture",
  "group.app": "App",
  "group.data": "Data",
  "nav.general": "General",
  "nav.runtimes": "Runtimes",
  "nav.remote": "Remote access",
  "nav.slash-commands": "Slash commands",
  "nav.launcher": "Launcher",
  "nav.screen": "Screen context",
  "nav.appearance": "Appearance",
  "nav.keyboard-shortcuts": "Keyboard shortcuts",
  "nav.notifications": "Notifications",
  "nav.permissions": "Permissions",
  "nav.archived": "Archived chats",

  // --- Permissions (shared with first-run onboarding) -------------------
  "permissions.title": "Permissions",
  "permissions.description":
    "What cetus can access on this Mac, and what each unlocks. Grant only what you need — every feature works without the others.",
  "permissions.note":
    "macOS may ask you to quit and reopen cetus after granting a permission for it to take effect.",
  "permissions.recheck": "Re-check",
  "permissions.grant": "Grant",
  "permissions.openSettings": "Open Settings",
  "permissions.status.granted": "Granted",
  "permissions.status.needed": "Needed",
  "permissions.notifications.label": "Notifications",
  "permissions.notifications.description":
    "Alerts when a task finishes or needs your input.",
  "permissions.accessibility.label": "Accessibility",
  "permissions.accessibility.description":
    "Global hotkeys, the quick launcher, and typing agent text into other apps.",
  "permissions.screen.label": "Screen Recording",
  "permissions.screen.description":
    "Screenshot launcher and screen-context memory (capturing what's on screen).",
  "permissions.fullDisk.label": "Full Disk Access",
  "permissions.fullDisk.description":
    'Lets agents read files inside other apps\' folders (Mail, WeChat, Notes…) without macOS asking "access data from other apps" every time.',

  // --- Onboarding (first run) -------------------------------------------
  "onboarding.welcome.title": "Pick your agents",
  "onboarding.welcome.subtitle":
    "cetus runs on the agents already signed in on this Mac, so there's no API key to paste. The ones that are ready are switched on.",
  "onboarding.welcome.start": "Continue",
  "onboarding.runtime.ready": "Ready",
  "onboarding.runtime.notInstalled": "Not installed",
  "onboarding.runtime.keyOptional": "No model yet",
  "onboarding.runtime.deepseekKey": "DeepSeek API key",
  "onboarding.runtime.save": "Save key",
  "onboarding.runtime.keyNote":
    "Optional. Add it now, or later in Settings → Models. Stored in your macOS Keychain.",
  "onboarding.runtime.note":
    "Only the agents left on appear in the runtime picker. Change this anytime in Settings → Runtimes.",
  "onboarding.skip": "Skip for now",
  "onboarding.back": "Back",
  "onboarding.done": "Done",
  "onboarding.permissions.title": "Grant permissions",
  "onboarding.permissions.subtitle":
    "Grant what you'd like to use now. You can change any of these later in Settings → Permissions.",
  "onboarding.permissions.note":
    "All optional — cetus runs fine without them, and each feature only needs the ones it uses.",

  // --- General ----------------------------------------------------------
  "general.title": "General",
  "remote.title": "Remote access",
  "remote.description":
    "Continue Cetus conversations from the Cetus iPhone app or another Mac, end-to-end encrypted.",
  "remote.enable": "Allow remote access",
  "remote.enableDescription":
    "Lets paired iPhones reach this Mac through the Cetus relay (it only forwards ciphertext), or over Tailscale when available.",
  "remote.keepAwake.label": "Keep this Mac awake for remote access",
  "remote.keepAwake.description":
    "While the mobile companion is on, hold off system sleep so your phone can always reach this Mac. The display still sleeps and locks.",
  "remote.ready": "Tailnet address ready",
  "remote.localOnly": "Local server ready",
  "remote.scanHint":
    "Scan this QR code once. Your phone keeps an authenticated session afterwards.",
  "remote.phoneRequirement":
    "Your phone needs the Tailscale app, signed into the same tailnet as this Mac.",
  "remote.proxyHint":
    "Running a proxy app on the phone (Clash, Shadowrocket, Surge…)? Add a DIRECT rule for *.ts.net first — fake-IP DNS hijacks Tailscale addresses and the pairing page won't open.",
  "remote.app.title": "Pair an iPhone or another Mac",
  "remote.app.hint":
    "Scan this code with the Cetus app on your iPhone, or copy the link into Settings → Remote → Other Macs on another Mac. Each code works once and expires after 15 minutes.",
  "remote.app.copy": "Copy pairing link",
  "remote.relay.connected": "Connected to relay",
  "remote.relay.connecting": "Connecting to relay…",
  "remote.relay.error": "Relay unreachable: {error}",
  "remote.devices.title": "Paired iPhones",
  "remote.devices.empty": "No iPhone paired yet.",
  "remote.devices.online": "Online",
  "remote.devices.lastSeen": "Last seen {when}",
  "remote.devices.revoke": "Revoke",
  "remote.lan.label": "Allow direct connections on this network",
  "remote.lan.description":
    "Other Macs and iPhones on the same Wi-Fi connect straight to this Mac instead of through the relay. Traffic stays end-to-end encrypted.",
  "remote.macs.title": "Other Macs",
  "remote.macs.description":
    "Use agents running on another Mac from here. Macs your iPhone is paired with link up on their own; otherwise turn on remote access on that Mac, copy its pairing link and paste it below. Its chats appear in your sidebar under its name. Removing a Mac or revoking a device removes it from all your Macs.",
  "remote.macs.pair": "Pair",
  "remote.macs.paired": "Paired with {name}",
  "remote.macs.remove": "Remove",
  "remote.macs.retry": "Retry",
  "remote.macs.connecting": "Connecting…",
  "remote.macs.offline": "Offline",
  "remote.macs.onlineVia": "Online via {via} · {ms} ms",
  "remote.macs.via.lan": "local network",
  "remote.macs.via.tailscale": "Tailscale",
  "remote.macs.via.relay": "relay",
  "remote.browser.title": "Browser access (Tailscale)",
  "remote.copy": "Copy pairing link",
  "remote.rotate": "Revoke phones",
  "remote.security":
    "Only conversation features are exposed. API keys, terminal control, local file browsing and Cetus settings stay on this Mac.",
  "general.description": "Language and app-level basics.",
  "runtimes.title": "Runtimes",
  "runtimes.description":
    "Choose which coding agents appear in runtime pickers and arrange them in your preferred order. The order also sets the ⌃1…⌃9 keyboard shortcuts: whoever is on top gets the first key, presets included.",
  "runtimes.builtIn": "Built in",
  "runtimes.lastEnabled": "At least one runtime has to stay on",
  "runtimes.installed": "Installed",
  "runtimes.notInstalled": "Not installed",
  "runtimes.codexNotSignedIn": "Not signed in",
  "runtimes.codexNotSignedIn.hint":
    "Codex is installed but has no credentials — run `codex login` in a terminal, or sessions will fail with a missing OPENAI_API_KEY error. Signing in to the Codex desktop app is not enough; the CLI keeps its own login.",
  "diagnostics.label": "Diagnostics",
  "diagnostics.description":
    "Copy a sanitized report (versions, PATH, runtime status, recent log) to attach when reporting a bug.",
  "diagnostics.copy": "Copy report",
  "diagnostics.copied": "Copied",
  "runtimes.dragToReorder": "Drag to reorder",
  "runtimes.shortcutHint":
    "Keyboard shortcut for this position — reordering moves it",
  "runtimes.enabled": "Enable {runtime}",
  "runtimes.preset": "Preset",
  "runtimes.presets.title": "Presets",
  "runtimes.presets.description":
    "Pin a runtime to a fixed model and reasoning effort. Presets appear in runtime pickers alongside the runtimes above and never change what they launch.",
  "runtimes.presets.add": "Add preset",
  "runtimes.presets.delete": "Delete preset",
  "runtimes.presets.runtime": "Runtime",
  "runtimes.presets.model": "Model",
  "runtimes.presets.reasoning": "Reasoning",
  "runtimes.behavior.title": "Runtime behavior",
  "runtimes.behavior.description":
    "Shared execution settings for external CLI and ACP runtimes.",
  "general.autoSortConversations.label": "Move active chats to the top",
  "general.autoSortConversations.description":
    "Reorder chats when they receive new messages. Turn this off to keep chats in creation order, with newly created chats at the top.",
  "general.autoUpdate.label": "Automatic updates",
  "general.autoUpdate.description":
    "Download updates in the background and apply them when you quit, or with a quiet restart while you're away and nothing is running.",
  "general.confirmQuit.label": "Confirm before quitting",
  "general.confirmQuit.description":
    "Ask before Cmd+Q closes Cetus, so a slip of the hand doesn't interrupt running agents.",
  "general.keepAwake.label": "Keep Mac awake while working",
  "general.keepAwake.description":
    "Hold off system sleep while an agent turn is running. The display still sleeps and locks; closing the lid still sleeps.",
  "general.cliAgents.label": "CLI agents: skip permission prompts",
  "general.cliAgents.description":
    "Let external runtimes run without approval prompts. Off = tool calls ask first through approval cards in the chat.",
  "general.cliWorktree.label": "CLI agents: isolate in git worktrees",
  "general.cliWorktree.description":
    "Run each conversation on its own branch in a separate git worktree, so agents never touch your checked-out files. Off = agents edit the workspace directly, like running the CLI in a terminal. Conversations that already have a worktree keep it.",
  "general.promptSuggestions.label": "Suggest next prompt",
  "general.promptSuggestions.description":
    "After each Claude Code turn, show its guess at what you'll type next as grey text in the empty composer. Press Tab to accept. Applies to new Claude Code sessions.",
  "update.check.label": "Updates",
  "update.check.current": "You're on v{version}.",
  "update.check.button": "Check for updates",
  "update.check.checking": "Checking…",
  "update.check.upToDate": "You're up to date.",
  "update.check.available": "v{version} is available.",
  "update.check.install": "Download & install",
  "update.check.restart": "Restart now",
  "update.installing": "Downloading update…",
  "update.installed": "Update downloaded — restart to apply.",
  "update.failed": "Update failed. Try again later.",

  // --- DeepSeek key & endpoint (shown in Models) ------------------------
  "providers.deepseek": "DeepSeek",
  "apiKeys.stored": "● stored",
  "apiKeys.unsaved": "● unsaved",
  "apiKeys.replace": "Replace",
  "apiKeys.deepseekUrl.label": "DeepSeek API URL",
  "apiKeys.deepseekUrl.hint":
    "Optional. Routes all DeepSeek traffic — the agent, web search, and titling — through a custom OpenAI-compatible base URL (proxy or self-host). Blank uses the default api.deepseek.com.",

  // --- Notifications ----------------------------------------------------
  "notifications.title": "Notifications",
  "notifications.description":
    "Get a desktop notification when a background task finishes or needs you — handy for long agent runs on the board.",
  "notifications.enable.label": "Enable notifications",
  "notifications.enable.description":
    "Master switch for all desktop notifications.",
  "notifications.blocked":
    "Notifications are blocked by your system. Allow them for Cetus in your OS settings.",
  "notifications.recheck": "Re-check",
  "notifications.notifyAbout": "Notify me about",
  "notifications.behavior": "Behavior",
  "notifications.mute.label": "Mute while Cetus is focused",
  "notifications.mute.description":
    "Only notify when the window is in the background.",
  "notifications.sound.label": "Sound",
  "notifications.sound.description":
    "Played with each notification. Pick one to hear it.",
  "notifications.sound.default": "System default",
  "notifications.sound.none": "None",
  // Event catalog (notifications.ts).
  "notifications.event.task_finished.label": "Task finished",
  "notifications.event.task_finished.description":
    "An agent run finished — a chat reply, a board task, or a scheduled automation (whether it succeeded or errored).",
  "notifications.event.awaiting_input.label": "Needs your input",
  "notifications.event.awaiting_input.description":
    "The agent is waiting for you to answer a prompt.",

  // --- Launcher ---------------------------------------------------------
  "launcher.title": "Quick launcher",
  "launcher.description":
    "Summon a floating panel from anywhere to start a session — optionally with a screenshot of your screen as context.",
  "launcher.needAccessibility":
    "The launcher needs Accessibility access to detect the ⌘ gesture system-wide.",
  "launcher.grantAccess": "Grant access",
  "launcher.openSettings": "Open Settings",
  "launcher.accessibilityGranted": "● Accessibility access granted",
  "launcher.needScreenRecording":
    "Screenshots need Screen Recording access — without it Cetus can only capture your wallpaper, not the windows on screen.",
  "launcher.screenRecordingGranted": "● Screen Recording access granted",
  "launcher.macOnly": "The global ⌘ gesture is available on macOS only.",
  "launcher.enable.label": "Enable quick launcher",
  "launcher.enable.description":
    "Trigger: {gesture}. Works even when Cetus is in the background.",
  "launcher.startup.label": "Launch on startup",
  "launcher.startup.description":
    "Start Cetus in the background automatically when you log in.",
  "launcher.gesture.doubleCmd": "Double-tap ⌘",
  "launcher.gesture.bothCmd": "Hold both ⌘ keys",
  "launcher.gesture.label": "Trigger gesture",
  "launcher.gesture.description": "How you summon the panel from anywhere.",
  "launcher.gesture.opt.both": "Both ⌘",
  "launcher.gesture.opt.bothOpt": "Both ⌥",
  "launcher.gesture.opt.double": "Double-tap ⌘",
  "launcher.gesture.opt.off": "Off",
  "launcher.gesture.opt.doubleOpt": "Double-tap right ⌥",
  "launcher.fn.plain.label": "Quick launch",
  "launcher.fn.plain.description": "Open the launcher (no screenshot).",
  "launcher.fn.shot.label": "Quick launch + screenshot",
  "launcher.fn.shot.description":
    "Select a screen area to attach — click for the full screen — then launch.",
  "launcher.summon.label": "Summon Cetus",
  "launcher.summon.description":
    "Global shortcut to bring Cetus to the front, switching desktops if it's on another.",
  "launcher.summon.placeholder": "Set shortcut",
  "launcher.summon.recording": "Press keys…",
  "launcher.summon.clear": "Clear shortcut",
  "launcher.session.label": "Default session",
  "launcher.session.description":
    "Start a fresh chat or continue your most recent one.",
  "launcher.session.opt.new": "New",
  "launcher.session.opt.last": "Last",
  "launcher.screenshot.label": "Screenshot by default",
  "launcher.screenshot.description":
    "Capture the screen as context each time the panel opens. You can still toggle it per launch.",

  // --- Appearance -------------------------------------------------------
  "appearance.title": "Appearance",
  "appearance.description":
    "Set the theme used across cetus. Changes apply instantly.",
  "appearance.theme.label": "Theme",
  "appearance.theme.description":
    "Follow the system appearance, or lock to light or dark.",
  "appearance.fontSize.label": "Interface font size",
  "appearance.fontSize.description":
    "Base size for menus, labels and the sidebar. Independent of ⌘+/⌘− window zoom.",
  "appearance.fontSize.default": "{size} px (default)",
  "appearance.fontSize.option": "{size} px",
  "appearance.messageFontSize.label": "Message font size",
  "appearance.messageFontSize.description":
    "Size of chat messages and the composer.",
  "appearance.messageFontSize.followInterface": "Match interface",
  "appearance.lineHeight.label": "Line height",
  "appearance.lineHeight.description":
    "Spacing between lines of interface and chat text.",
  "appearance.lineHeight.compact": "Compact",
  "appearance.lineHeight.default": "Default",
  "appearance.lineHeight.relaxed": "Relaxed",
  "appearance.lineHeight.loose": "Loose",
  "appearance.permaLayers.label": "Smooth hover rendering",
  "appearance.permaLayers.description":
    "Keeps hover fades on dedicated compositing layers so rows don't twitch at fractional zoom. Uses extra graphics memory; turn off to compare.",
  "appearance.skin.label": "Skin",
  "appearance.skin.description":
    "Pick a template, then fine-tune the handful of colors everything else derives from. Light and dark are set separately.",
  "appearance.skin.customized": "customized",
  "appearance.skin.variant.light": "Light",
  "appearance.skin.variant.dark": "Dark",
  "appearance.skin.reset": "Reset to {preset}",
  "appearance.skin.seed.surface": "Surface",
  "appearance.skin.seed.ink": "Ink",
  "appearance.skin.seed.accent": "Accent",
  "appearance.skin.seed.diffAdded": "Diff added",
  "appearance.skin.seed.diffRemoved": "Diff removed",
  "appearance.skin.seed.skill": "Skill",
  "appearance.skin.seed.contrast": "Contrast",

  // --- Keyboard shortcuts ----------------------------------------------
  "keyboard.title": "Keyboard shortcuts",
  "keyboard.description":
    "Customize app shortcuts used while Cetus is focused. Global shortcuts for the launcher stay in its own section.",
  "keyboard.search": "Search shortcuts",
  "keyboard.resetAll": "Reset all",
  "keyboard.column.command": "Command",
  "keyboard.column.keybinding": "Keybinding",
  "keyboard.empty": "No shortcuts match your search.",
  "keyboard.unassigned": "Unassigned",
  "keyboard.clear": "Clear shortcut",
  "keyboard.reset": "Reset to default",
  "keyboard.conflict": "Also assigned to {commands}.",
  "keyboard.runtimeSlot.current": "Currently {runtime}.",
  "keyboard.runtimeSlot.pinned":
    "Always {runtime} — the built-in runtime keeps the first slot.",
  "keyboard.runtimeSlot.empty":
    "Empty — enable more runtimes in Settings › Runtimes.",

  // --- Screen context ---------------------------------------------------
  "screen.title": "Screen context",
  "screen.description":
    "Periodically capture your screen and read it on-device (Apple Vision OCR) so the agent can recall what you were working on. Images and text stay on your Mac — nothing is uploaded.",
  "screen.macOnly":
    "Screen capture is tuned for macOS; on-device OCR uses Apple Vision.",
  "screen.browse": "Browse captured frames",
  "screen.enable.label": "Enable screen capture",
  "screen.enable.description":
    "Off by default. When on, Cetus captures at the moments that matter — pressing Enter, saving or copying, switching windows, pausing after typing — plus a fallback timer.",
  "screen.interval.label": "Fallback interval",
  "screen.interval.description":
    "Seconds between timer captures when no event fires. Near-identical frames are skipped automatically.",
  "screen.interval.unit": "sec",
  "screen.retention.label": "Keep text for",
  "screen.retention.description":
    "Searchable on-screen text older than this is deleted. Text is tiny — this can be long. Set 0 to keep forever.",
  "screen.retention.unit": "days",
  "screen.frameRetention.label": "Keep images for",
  "screen.frameRetention.description":
    "Full frames and thumbnails older than this are deleted from disk; the searchable text above stays. Images are ~99% of the disk use. Set 0 to keep images as long as the text.",
  "screen.frameRetention.unit": "days",
  "screen.ocr.label": "Read text on-device (OCR)",
  "screen.ocr.description":
    "Use Apple Vision to extract on-screen text so the agent can search it. Runs locally.",
  "screen.excluded.label": "Excluded apps",
  "screen.excluded.description":
    "Comma-separated app names or bundle ids. Capture is skipped while one of these is frontmost (e.g. 1Password, Messages).",
  "screen.frames.one":
    "{count} frame captured · macOS asks for Screen Recording permission the first time capture runs.",
  "screen.frames.other":
    "{count} frames captured · macOS asks for Screen Recording permission the first time capture runs.",

  // --- Ambient text context (accessibility collector) --------------------
  "ambient.title": "Ambient context",
  "ambient.description":
    "Keep a rolling, text-only memory of what you're looking at by reading the frontmost app's accessibility tree — window titles, visible text, browser URLs. No screenshots, no keystrokes, never password fields. Everything stays on your Mac.",
  "ambient.enable.label": "Enable ambient context",
  "ambient.enable.description":
    "Off by default. When on, chats can attach a summary of your recent activity via the composer's radar toggle.",
  "ambient.retention.label": "Keep history for",
  "ambient.retention.description":
    "Older entries are deleted automatically. Set 0 to keep forever.",
  "ambient.retention.unit": "days",
  "ambient.excluded.label": "Excluded apps",
  "ambient.excluded.description":
    "Comma-separated app names or bundle ids. Nothing is read while one of these is frontmost (e.g. 1Password, banking apps).",
  "ambient.clear": "Delete all history",
  "ambient.entries.one":
    "{count} entry stored · reading window text uses the Accessibility permission.",
  "ambient.entries.other":
    "{count} entries stored · reading window text uses the Accessibility permission.",

  // --- Archived chats ---------------------------------------------------
  "archived.title": "Archived chats",
  "archived.description":
    "Conversations you've archived from the sidebar. Restore one to bring it back, or clear them all to free up space — deletion is permanent.",
  "archived.loading": "Loading…",
  "archived.empty": "No archived chats.",
  "archived.count.one": "{count} archived chat",
  "archived.count.other": "{count} archived chats",
  "archived.deleteAllPrompt": "Delete all {count}?",
  "archived.deleting": "Deleting…",
  "archived.deleteAll": "Delete all",
  "archived.untitled": "Untitled",
  "archived.archivedOn": "Archived {date}",
  "archived.restore": "Restore",
  "archived.deleteAria": "Delete chat",

  "autoArchive.enable.label": "Auto-archive idle chats",
  "autoArchive.enable.description":
    "Automatically move conversations you haven't touched in a while into the archive. They stay restorable here.",
  "autoArchive.threshold.label": "Archive after",
  "autoArchive.threshold.description":
    "How long a conversation can sit untouched before it's archived. Open chats, unread results, and automation results are left alone.",
  "autoArchive.unit.hours": "hours",
  "autoArchive.unit.days": "days",

  "autoDelete.enable.label": "Auto-delete archived chats",
  "autoDelete.enable.description":
    "Permanently delete chats that have sat in the archive for a while. This can't be undone.",
  "autoDelete.threshold.label": "Delete after",
  "autoDelete.threshold.description":
    "How long a chat stays in the archive before it's deleted. Only archived chats are affected; anything still in the sidebar is never touched.",

  // --- Slash commands ---------------------------------------------------
  "slashCmd.title": "Slash commands",
  "slashCmd.description":
    "Reusable prompt snippets you trigger by typing /name in the composer — picking one expands it into the message before it's sent. Stored locally on this device, they appear alongside your skills in the composer's slash menu.",
  "slashCmd.new": "New command",
  "slashCmd.loading": "Loading…",
  "slashCmd.empty": "No commands yet",
  "slashCmd.count.one": "{count} command",
  "slashCmd.count.other": "{count} commands",
  "slashCmd.editAria": "Edit command",
  "slashCmd.delete": "Delete",
  "slashCmd.deleteAria": "Delete command",
  "slashCmd.editor.newTitle": "New slash command",
  "slashCmd.editor.editTitle": "Edit slash command",
  "slashCmd.editor.namePlaceholder": "name, e.g. summarize",
  "slashCmd.editor.descPlaceholder": "What does it do? (one line, optional)",
  "slashCmd.editor.promptPlaceholder":
    "The prompt this expands to. Write it as you'd type the message.",
  "slashCmd.editor.saving": "Saving…",
  "slashCmd.editor.save": "Save",

};
