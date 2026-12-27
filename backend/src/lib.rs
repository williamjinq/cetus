#[path = "app/pi_install.rs"]
mod pi_install;
use pi_install::*;
#[path = "app/window_lifecycle.rs"]
mod window_lifecycle;
pub(crate) use window_lifecycle::*;
#[path = "app/environment.rs"]
mod environment;
use environment::*;
mod ambient;
mod app_event;
#[path = "app/app_state.rs"]
mod app_state;
mod artifact_thumbnail;
mod auto_archive;
mod automation;
mod automation_api;
mod automation_tool;
mod awake;
mod ax;
mod bash;
pub use cetus_bridge::{bridge, pi_rpc};
mod capture;
pub mod cli;
mod cli_backend;
mod commands;
mod context_budget;
mod context_now;
mod control;
mod coordinator;
mod custom_models;
#[cfg(feature = "devtest")]
mod devtest;
mod diagnostics;
#[cfg(not(test))]
mod electron;
mod folders;
mod host_bridge;
mod host_tunnel;
#[cfg(target_os = "macos")]
mod hotkey;
mod input_signals;
mod locale;
mod mac_presence;
mod model;
mod model_bridge;
mod monitor;
mod notify;
mod ocr;
mod owner;
mod owner_api;
#[cfg(target_os = "macos")]
mod panel;
mod prompts;
mod provider;
mod quick;
mod remote;
mod remote_hosts;
mod remote_mesh;
mod remote_push;
mod remote_secure;
mod resources;
mod scheduler;
mod search_index;
mod secrets;
mod slash_commands;
mod snip;
mod store;
mod terminal;
#[cfg(target_os = "macos")]
mod text_input;
#[cfg(not(target_os = "macos"))]
#[path = "text_input_stub.rs"]
mod text_input;
mod titling;
mod updater;
mod usage;
mod webview_health;
mod window_geom;

use host::{AppHandle, Listener, Manager};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::Mutex;

const PI_BINARY_NAME: &str = if cfg!(windows) { "pi.exe" } else { "pi" };

/// Pool of `pi --mode rpc` child processes — one per active conversation.
///
/// Processes are lazy: a conversation only gets a pi spawned the first time
/// we need to interact with it (sendPrompt, switch + load messages, …). They
/// stay alive for the rest of the session until the conversation is archived,
/// deleted, or an API key changes (which forces a full pool reset to pick up
/// new env vars).
pub struct AppState {
    pub store: Arc<store::Store>,
    /// Conversation currently visible in the chat pane. Auto-archive skips this
    /// row even if its persisted `updated_at` is old, so a chat can't disappear
    /// while the user is reading it.
    active_conversation: Arc<Mutex<Option<String>>>,
    /// Shared with the scheduler task so an automation-fired conversation's pi
    /// lands in the same pool the rest of the app reuses via `pi_for`.
    pis: Arc<Mutex<HashMap<String, Arc<pi_rpc::PiRpc>>>>,
    /// Automation ids with a fire in flight — shared with the scheduler so a
    /// manual run-now and the tick can't double-fire. Std mutex (set ops only).
    inflight: scheduler::InFlight,
    handle: AppHandle,
    sessions_dir: PathBuf,
    pi_bin: PathBuf,
    /// Root of the app's data dir (where the lazily-compiled native helpers and
    /// other on-disk state live).
    pub app_data_dir: PathBuf,
    /// User-facing default workspace (~/cetus). Used when a conversation has no
    /// explicit workspace_dir set.
    pub default_workspace: PathBuf,
    /// Live view of the quick-launcher gesture config, shared with the native
    /// key-tap thread so settings changes apply without a restart.
    pub quick: quick::QuickRuntime,
    /// In-flight CLI-backend turns (claude-code / codex), keyed by conversation
    /// id. Presence = a turn is running; the Notify is its kill switch (fired
    /// with `notify_one` so a signal sent between stream reads isn't lost) and
    /// the sender feeds the child's stdin (control responses answering
    /// permission prompts / AskUserQuestion).
    cli_turns: std::sync::Mutex<HashMap<String, CliTurnHandle>>,
    /// Conversation-scoped Claude Code processes. Unlike `cli_turns` (which is
    /// only the currently streaming UI turn), these remain alive while idle so
    /// Claude's background Bash jobs can survive across replies.
    claude_sessions:
        std::sync::Mutex<HashMap<String, cetus_bridge::cli_agent::ClaudeSessionHandle>>,
    /// Conversation-scoped Codex app-server threads. Background terminals are
    /// owned here and therefore survive `turn/completed`.
    codex_sessions: std::sync::Mutex<HashMap<String, cetus_bridge::cli_agent::CodexSessionHandle>>,
    /// Conversation-scoped native ACP sessions (OpenCode / Grok Build / Kimi).
    acp_sessions: std::sync::Mutex<HashMap<String, cetus_bridge::cli_agent::AcpSessionHandle>>,
    /// Last slash-command/skill catalog reported by each live CLI session.
    /// Unlike the matching UI event, this survives a renderer reload, so the
    /// composer can hydrate the menu without restarting the vendor process.
    cli_commands: std::sync::Mutex<HashMap<String, Vec<serde_json::Value>>>,
    /// Same catalog, but keyed by "{backend}\n{cwd}" and resolved by probing
    /// the runtime directly, so the new-chat composer (which has no
    /// conversation yet) can show the runtime's real commands and skills.
    cli_command_catalogs: std::sync::Mutex<HashMap<String, Vec<serde_json::Value>>>,
    /// Auto-retry bookkeeping for CLI turns that settled on a transient
    /// provider error (429 burst / overload), keyed by conversation id.
    /// `generation` counts dispatches: a scheduled retry snapshots it and
    /// fires only if nothing else (user send, steer redispatch) dispatched in
    /// the meantime. `attempts` counts consecutive auto-retries and resets on
    /// any turn that settles without a transient error.
    cli_auto_retry: std::sync::Mutex<HashMap<String, CliAutoRetry>>,
}

/// See [`AppState::cli_auto_retry`].
#[derive(Default, Clone, Copy)]
pub struct CliAutoRetry {
    pub attempts: u32,
    pub generation: u64,
}

/// One line bound for a running CLI turn's stdin.
pub enum CliInput {
    /// A raw protocol line (control_response answering a permission prompt
    /// or AskUserQuestion).
    Line(String),
    /// A steered user message: `line` is the stdin injection, `message` the
    /// PiMessage-shaped user row the claude session splices into the
    /// transcript at the steer's merge point (so it renders and persists
    /// where it landed in the turn, not after it).
    Steer {
        line: String,
        message: serde_json::Value,
    },
}

/// Handles onto one running CLI-backend turn.
struct CliTurnHandle {
    kill: Arc<tokio::sync::Notify>,
    input: tokio::sync::mpsc::UnboundedSender<CliInput>,
    /// Steer messages injected into this turn's stdin and not yet settled by
    /// the runner (see `run_cli_turn`'s steer grace). Bumped before the line
    /// is sent so the runner can't observe the message without the count.
    steer_pending: Arc<std::sync::atomic::AtomicUsize>,
    /// Fired (notify_one — the permit survives a fire-before-wait race) by
    /// `end_cli_turn` once the turn fully settled: outcome persisted,
    /// registration cleared. The codex steer path waits on this before
    /// redispatching so the interrupted turn's partial messages and resume
    /// token are on disk first.
    done: Arc<tokio::sync::Notify>,
    /// Set true the instant the runner emits this turn's `agent_end` (via the
    /// dispatch's ClosingSink), BEFORE that event reaches the frontend. Past
    /// this point the child no longer reads stdin, so a steer would vanish into
    /// a dead pipe. The frontend flushes its follow-up queue exactly on
    /// `agent_end`, and that flush lands here while the turn is still registered
    /// (unregistration trails persistence) — the flag routes it to a fresh
    /// resuming turn instead of a lost steer.
    closing: Arc<std::sync::atomic::AtomicBool>,
}

/// Outcome of trying to steer a prompt into a running CLI turn.
pub enum CliSteer {
    /// Injected into a live turn's stdin.
    Steered,
    /// The turn is wrapping up (past `agent_end`): wait on the settlement
    /// signal, then redispatch the prompt as a fresh turn resuming the thread.
    Closing(Arc<tokio::sync::Notify>),
    /// No turn is running — dispatch a fresh turn directly.
    Idle,
}

/// Logging: stdout (the dev terminal) AND a daily-rolling file under the app
/// data dir, so sessions are diagnosable after the fact — including packaged
/// builds, where stdout goes nowhere. The non-blocking writer's guard must
/// outlive the process; parked in a static.
fn init_logging() {
    use tracing_subscriber::layer::SubscriberExt;
    use tracing_subscriber::util::SubscriberInitExt;

    static LOG_GUARD: std::sync::OnceLock<tracing_appender::non_blocking::WorkerGuard> =
        std::sync::OnceLock::new();
    let file_layer = log_dir().and_then(|dir| {
        std::fs::create_dir_all(&dir).ok()?;
        prune_old_logs(&dir);
        let (writer, guard) =
            tracing_appender::non_blocking(tracing_appender::rolling::daily(&dir, "cetus.log"));
        let _ = LOG_GUARD.set(guard);
        Some(
            tracing_subscriber::fmt::layer()
                .with_ansi(false)
                .with_writer(writer),
        )
    });
    let _ = tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info,cetus_lib=debug")),
        )
        .with(tracing_subscriber::fmt::layer())
        .with(file_layer)
        .try_init();
}

/// Boot the backend inside the Electron host. Called once by the Node-API
/// addon (`electron.rs`) after the host runtime and the app windows exist.
pub fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    set_app_meta(
        app.config().identifier.clone(),
        app.package_info().version.to_string(),
    );
    adopt_login_shell_env();
    init_logging();

    app.set_invoke_handler(Box::new(host::generate_handler![
        commands::list_conversations,
        commands::new_conversation,
        commands::fork_conversation,
        commands::switch_conversation,
        commands::conversation_summaries,
        commands::set_active_conversation,
        commands::set_conversation_unread,
        commands::set_conversation_pinned,
        commands::archive_conversation,
        commands::clear_interrupted,
        commands::claim_auto_resume,
        commands::set_review_state,
        commands::delete_conversation,
        commands::rename_conversation,
        commands::send_prompt,
        commands::compact_conversation,
        commands::get_conversation,
        commands::set_conversation_backend,
        commands::conversation_worktree,
        commands::workspace_git_branch,
        commands::workspace_repo_icon,
        commands::set_conversation_cli_model,
        remote::get_remote_settings,
        remote::set_remote_enabled,
        remote::set_remote_keep_awake,
        remote::rotate_remote_access,
        remote::set_remote_lan_enabled,
        remote_hosts::remote_hosts_list,
        remote_hosts::remote_hosts_pair,
        remote_hosts::remote_hosts_remove,
        remote_hosts::remote_hosts_reconnect,
        remote_hosts::remote_hosts_rpc,
        remote::revoke_remote_device,
        remote::set_remote_sidebar,
        remote::set_remote_draft,
        remote::get_remote_drafts,
        resources::resources_snapshot,
        usage::provider_usage,
        cli_backend::get_cli_agent_settings,
        cli_backend::set_cli_agent_settings,
        cli_backend::get_cli_defaults,
        cli_backend::get_cli_runtime_status,
        diagnostics::export_diagnostics,
        cli_backend::get_cli_commands,
        cli_backend::probe_cli_commands,
        cli_backend::cli_control_respond,
        commands::retry_last_turn,
        commands::abort,
        commands::pi_ping,
        webview_health::webview_heartbeat,
        webview_health::wake_main_webview,
        commands::default_workspace,
        commands::pick_workspace_dir,
        folders::check_workspace_folders,
        folders::relocate_workspace,
        commands::save_artifact_copy,
        commands::list_workspace_files,
        commands::list_workspace_directory,
        commands::search_workspace_files,
        commands::export_conversation_transcript,
        commands::create_workspace_entry,
        commands::rename_workspace_entry,
        commands::trash_workspace_entry,
        commands::set_workspace,
        commands::set_model_choice,
        commands::get_model_choice,
        commands::extension_ui_respond,
        coordinator::coordinator_registry,
        coordinator::coordinator_register,
        coordinator::coordinator_link_thread,
        coordinator::coordinator_place,
        coordinator::coordinator_instructions,
        coordinator::set_coordinator_instructions,
        coordinator::coordinator_cli_respond,
        commands::list_api_keys,
        commands::list_api_keys_masked,
        commands::reveal_api_key,
        commands::set_api_key,
        commands::delete_api_key,
        commands::log_fe,
        commands::read_text_file,
        commands::read_dropped_file,
        commands::read_workspace_text_file,
        commands::write_workspace_text_file,
        commands::reveal_in_finder,
        commands::open_external,
        commands::open_browser_window,
        commands::open_browser_panel,
        commands::set_browser_panel_bounds,
        commands::set_browser_panel_annotation_mode,
        commands::close_browser_panel,
        commands::open_path,
        commands::save_attachment,
        commands::read_clipboard_file_paths,
        commands::list_automations,
        commands::create_automation,
        commands::update_automation,
        commands::delete_automation,
        commands::set_automation_enabled,
        commands::run_automation_now,
        commands::list_owners,
        commands::get_owner,
        commands::create_owner,
        commands::update_owner,
        commands::delete_owner,
        commands::set_owner_paused,
        commands::link_owner_workspace,
        commands::unlink_owner_workspace,
        commands::run_owner_now,
        commands::message_owner,
        commands::list_owner_runs,
        commands::owner_metrics,
        commands::list_owner_schedules,
        commands::add_owner_schedule,
        commands::edit_owner_schedule,
        commands::remove_owner_schedule,
        commands::list_owner_inbox,
        commands::resolve_owner_inbox,
        commands::read_owner_file,
        commands::write_owner_file,
        commands::get_capture_settings,
        commands::set_capture_settings,
        commands::capture_stats,
        commands::recent_screenshots,
        commands::search_screenshots,
        commands::search_conversations,
        commands::get_ambient_settings,
        commands::set_ambient_settings,
        commands::ambient_stats,
        commands::recent_ambient_context,
        commands::search_ambient_context,
        commands::clear_ambient_history,
        commands::ambient_recent_summary,
        commands::set_theme_appearance,
        provider::get_deepseek_base_url,
        provider::set_deepseek_base_url_cmd,
        locale::get_ui_locale,
        locale::set_ui_locale,
        custom_models::list_custom_providers,
        custom_models::upsert_custom_provider,
        custom_models::delete_custom_provider,
        auto_archive::get_auto_archive_settings,
        auto_archive::set_auto_archive_settings,
        slash_commands::list_slash_commands,
        slash_commands::upsert_slash_command,
        slash_commands::delete_slash_command,
        quick::get_quick_settings,
        quick::set_quick_settings,
        updater::check_for_update,
        updater::install_update,
        updater::update_download_progress,
        updater::ignore_update_version,
        updater::pending_update_version,
        updater::pending_restart_prompt,
        updater::relaunch_app,
        quick::quick_recapture_screenshot,
        quick::quick_dismiss,
        quick::quick_submit,
        quick::quick_set_scale,
        quick::quick_set_content_height,
        quick::accessibility_trusted,
        quick::request_accessibility,
        quick::open_accessibility_settings,
        quick::screen_recording_trusted,
        quick::request_screen_recording,
        quick::open_screen_recording_settings,
        quick::full_disk_access_trusted,
        quick::open_full_disk_access_settings,
        snip::snip_finish,
        snip::snip_cancel,
        artifact_thumbnail::get_artifact_thumbnail,
        notify::post_notification,
        notify::play_notification_sound,
        remote_push::push_finished,
        bash::run_bash,
        terminal::terminal_start,
        terminal::terminal_write,
        terminal::terminal_resize,
        terminal::terminal_stop,
    ]));

    // Configurable global summon shortcut: toggles the main window — forward
    // if cetus is in the background (macOS switches to its Space on
    // activation), or hidden ⌘H-style if it's already frontmost.
    host::plugins::global_shortcut::set_handler(|app, _shortcut, event| {
        if event.state() == host::plugins::global_shortcut::ShortcutState::Pressed {
            toggle_main(app);
        }
    });

    setup(app)
}

fn setup(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // Started as a login item (the autostart plugin appends `--autostart`):
    // keep cetus resident in the background instead of popping the main window in
    // the user's face right after they log in.
    // Same after the idle update restart relaunched a hidden window.
    if std::env::args().any(|a| a == "--autostart" || a == updater::BACKGROUND_RELAUNCH_ARG) {
        if let Some(win) = app.get_webview_window("main") {
            let _ = win.hide();
        }
    }

    let handle = app.handle().clone();
    let app_data_dir = app
        .path()
        .app_data_dir()
        .expect("failed to resolve app data dir");
    // One-time migration across the kott→cetus rename: the bundle
    // identifier changed (dev.jinqiu.kott → dev.cetus.app), which
    // moved the app data dir to a fresh, empty path. If the new dir
    // doesn't exist yet but the old one does, copy it over so existing
    // settings, conversations, memory, and logs carry across. Copy (not
    // move) so a downgrade still finds its data.
    // Trigger on the core DB being absent rather than the dir: an
    // earlier launch of the renamed build may have already created an
    // empty data dir, which would otherwise block the migration.
    if !app_data_dir.join("pi-desktop.db").exists() {
        if let Some(old) = app_data_dir
            .parent()
            .map(|p| p.join("dev.jinqiu.kott"))
            .filter(|p| p.is_dir())
        {
            let migrate = || -> std::io::Result<()> {
                std::fs::create_dir_all(&app_data_dir)?;
                for entry in std::fs::read_dir(&old)? {
                    let entry = entry?;
                    // Skip pi-install: a regenerable build artifact that's
                    // re-synced on launch. Copying it would also drag the
                    // stale pre-rename extension dir along.
                    if entry.file_name().to_str() == Some("pi-install") {
                        continue;
                    }
                    let to = app_data_dir.join(entry.file_name());
                    if entry.file_type()?.is_dir() {
                        copy_dir_recursive(&entry.path(), &to)?;
                    } else {
                        std::fs::copy(entry.path(), &to)?;
                    }
                }
                Ok(())
            };
            match migrate() {
                Ok(()) => tracing::info!(
                    "migrated app data {} -> {}",
                    old.display(),
                    app_data_dir.display()
                ),
                Err(e) => tracing::warn!("app data migration skipped: {e}"),
            }
        }
    }
    std::fs::create_dir_all(&app_data_dir).ok();
    let sessions_dir = app_data_dir.join("sessions");
    std::fs::create_dir_all(&sessions_dir).ok();
    let db_path = app_data_dir.join("pi-desktop.db");

    // Resolve bundled pi-install. The resource dir is read-only in
    // production (.app/Contents/Resources), so on first launch we copy
    // the whole tree to <app_data>/pi-install and run pi from there.
    // PI_INSTALL env var overrides for local dev iteration.
    let pi_dir = resolve_pi_install(app.handle(), &app_data_dir).expect("locate/install pi tree");
    let pi_bin = pi_dir.join(PI_BINARY_NAME);

    let store = Arc::new(store::Store::open(&db_path).expect("open sqlite store"));
    // A fresh process can't have live CLI turns, so any row still
    // "running" was cut down mid-run — by a crash or kill that never
    // reached the exit hook below. Demote them so the UI can offer to
    // resume. (Quit/update-restart already demoted theirs on exit;
    // this boot sweep is the backstop and the primary path.)
    match store.mark_running_interrupted() {
        Ok(n) if n > 0 => {
            tracing::info!("marked {n} conversation(s) interrupted from a previous run")
        }
        Ok(_) => {}
        Err(e) => tracing::warn!("interrupted-run sweep failed: {e}"),
    }
    // Size/position the main window before it's presented: restore the
    // user's last geometry, or default to 90% of the current monitor,
    // centered, on the first ever launch. Tracking + persistence is wired
    // up below via the main window's event handler and the exit flush.
    window_geom::restore_or_default(app.handle(), &store);
    // Default workspace lives under the user's home so the agent writes
    // where the user expects, not inside the app's install tree.
    // `<app_data>/workspace` is the pre-Windows-home fallback: installs
    // made while `dirs_home()` was HOME-only put their "Chat"
    // conversations there, and those rows carry the absolute path, so
    // keep using it wherever it already exists rather than stranding
    // them under a folder named "workspace".
    let legacy_workspace = app_data_dir.join("workspace");
    let default_workspace = match dirs_home() {
        Some(home) if !legacy_workspace.is_dir() => home.join("cetus"),
        Some(_) | None => legacy_workspace,
    };
    std::fs::create_dir_all(&default_workspace).ok();
    tracing::info!("default workspace: {}", default_workspace.display());

    // Quick-launcher config drives both the panel and the native gesture
    // listener; build the shared runtime from persisted settings.
    quick::migrate_shortcut_defaults(&store);
    let quick_settings = quick::load_settings(&store);
    let quick_runtime = quick::QuickRuntime::from_settings(&quick_settings);

    // The pool + dedup set are shared by AppState and the scheduler.
    let pis: Arc<Mutex<HashMap<String, Arc<pi_rpc::PiRpc>>>> = Arc::new(Mutex::new(HashMap::new()));
    let inflight: scheduler::InFlight =
        Arc::new(std::sync::Mutex::new(std::collections::HashSet::new()));
    {
        let automation_ctx = automation_tool::AutomationToolCtx {
            store: store.clone(),
            pool: pis.clone(),
            handle: handle.clone(),
            default_workspace: default_workspace.clone(),
        };
        app.handle().listen("app-event", move |event| {
            let payload = event.payload();
            automation_tool::maybe_handle_automation_request(&automation_ctx, payload);
        });
    }

    // pi processes are lazy-spawned per-conversation in pi_for(); no
    // global pi at boot.
    app.manage(AppState {
        store,
        active_conversation: Arc::new(Mutex::new(None)),
        pis,
        inflight,
        handle,
        sessions_dir,
        pi_bin,
        app_data_dir: app_data_dir.clone(),
        default_workspace,
        quick: quick_runtime.clone(),
        cli_turns: std::sync::Mutex::new(HashMap::new()),
        claude_sessions: std::sync::Mutex::new(HashMap::new()),
        codex_sessions: std::sync::Mutex::new(HashMap::new()),
        acp_sessions: std::sync::Mutex::new(HashMap::new()),
        cli_commands: std::sync::Mutex::new(HashMap::new()),
        cli_command_catalogs: std::sync::Mutex::new(HashMap::new()),
        cli_auto_retry: std::sync::Mutex::new(HashMap::new()),
    });
    // Idle-sleep holds (agent turns, remote access). Must be
    // live before the remote server starts so its hold registers.
    awake::initialize(app.handle());
    app.manage(std::sync::Arc::new(remote_secure::SecureState::load(
        &app.state::<AppState>().store,
    )));
    let remote_runtime = remote::RemoteRuntime::new(&app.state::<AppState>().store);
    app.manage(remote_runtime);
    remote::initialize(app.handle().clone());
    // Forgotten / re-paired members of the trust circle.
    app.manage(std::sync::Arc::new(remote_mesh::Mesh::load(
        &app.state::<AppState>().store,
    )));
    // Other Macs this one is paired to as a client.
    app.manage(std::sync::Arc::new(remote_hosts::RemoteHosts::load(
        &app.state::<AppState>().store,
    )));
    remote_hosts::initialize(app.handle().clone());
    app.manage(terminal::TerminalRuntime::default());

    // Background scheduler: fires due automations on a timer. Shares the
    // managed AppState's pi pool + store via a cheap ctx clone.
    let sched_ctx = app.state::<AppState>().scheduler_ctx();
    host::async_runtime::spawn(scheduler::run_scheduler(sched_ctx));

    // Auto-archive: opt-in background sweep that archives conversations
    // left untouched past the user's idle threshold. No-op while off.
    auto_archive::spawn_auto_archiver(app.handle().clone());

    // ⌘K content search index: backfills every conversation (archived
    // included) after a startup grace, then keeps stale rows current.
    search_index::spawn_indexer(app.handle().clone());

    // Always-on control socket + the `cetus` CLI shim: the supported
    // path for third-party CLI runtimes (claude-code / codex) to read
    // and edit automations through the running app instead of poking
    // the sqlite file. See `control.rs`.
    control::install_cli_shim(&app.state::<AppState>().app_data_dir);
    // The Owner manual every owner run reads first (see owner.rs).
    owner::install_manual(&app.state::<AppState>().app_data_dir);
    control::start(app.handle().clone());

    // DEV-ONLY external eval bridge (M4). Compiled out of release; the
    // server itself early-returns unless CETUS_DEVTEST=1 / CETUS_DEVTEST_SOCK
    // is set, so this line is safe to leave in a devtest build.
    #[cfg(feature = "devtest")]
    devtest::start_uds_server(app.handle().clone());

    // cetus stays resident in the background so the global launcher
    // keeps working after the main window is closed. Closing any window
    // just HIDES it; a Dock click (reopen) or the summon hotkey brings the
    // main window back. Quit is Cmd+Q or the Dock menu.
    // Main window: park it warm on close (keeps its webview from being
    // discarded so reopening after idle doesn't flash). Other windows
    // just hide.
    if let Some(win) = app.get_webview_window("main") {
        let app_handle = app.handle().clone();
        let win_geom = win.clone();
        win.on_window_event(move |event| match event {
            host::WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                // Capture the real on-screen geometry before park tucks
                // the window off-screen, then persist it.
                window_geom::record(&win_geom, false);
                park_main(&app_handle);
            }
            // Remember wherever the user drags/resizes the window to.
            host::WindowEvent::Moved(_) | host::WindowEvent::Resized(_) => {
                window_geom::record(&win_geom, true);
            }
            // A fully-shown main window that just became key MUST accept
            // the mouse. The warm-park dance can leave `ignoresMouseEvents`
            // set under a close→reopen race (see panel::enable_mouse_events),
            // which deadens clicks — and so the keyboard, since you can't
            // click to take key focus — until you Cmd-Tab away and back.
            // Healing it on every key-gain makes that self-correct, and
            // turns the Cmd-Tab the user would otherwise need into a no-op
            // recovery (it fires this event too). Safe + idempotent: a key
            // window never legitimately ignores the mouse, and a parked
            // sliver is never key.
            #[cfg(target_os = "macos")]
            host::WindowEvent::Focused(true) => {
                let app_h = app_handle.clone();
                let _ = app_handle.run_on_main_thread(move || {
                    if let Some(w) = app_h.get_webview_window("main") {
                        if let Ok(ptr) = w.ns_window() {
                            crate::panel::enable_mouse_events(ptr);
                        }
                    }
                });
                updater::check_after_focus(app_handle.clone());
            }
            _ => {}
        });
    }
    // NOTE: there used to be an NSApplicationDidBecomeActive observer
    // here that summoned a parked/hidden/off-Space main window on ANY
    // activation (Cmd-Tab, Mission Control, App Exposé). It fought
    // Mission Control's own raise (window landed under others) and was
    // removed in favor of stock macOS behavior: activation alone brings
    // nothing back; recall paths are the Dock click (`Reopen` handler),
    // and the summon hotkey.
    //
    // What remains is a WATCH-ONLY probe for the "Mission Control
    // leaves the main window at the bottom" family: every activation /
    // deactivation / Space change logs each window's ordering state
    // (search the log for "activation-watch") so the next recurrence
    // can be attributed. Sole permitted action: a quick-launcher panel
    // found still ordered in while its `shown` flag says dismissed (a
    // leaked dismiss path — the prime suspect for stealing Mission
    // Control's raise) is parked again. orderOut only; per the note
    // above, this observer must NEVER order any window front.
    #[cfg(target_os = "macos")]
    {
        let app_h = app.handle().clone();
        panel::install_activation_watch(move |event| {
            let labels: Vec<(String, usize)> = app_h
                .webview_windows()
                .iter()
                .filter_map(|(label, w)| w.ns_window().ok().map(|p| (label.clone(), p as usize)))
                .collect();
            tracing::info!(
                "activation-watch {event}: {}",
                panel::order_snapshot(&labels)
            );
            if event != "did-become-active" {
                return;
            }
            let launcher_shown = app_h
                .state::<AppState>()
                .quick
                .shown
                .load(std::sync::atomic::Ordering::Relaxed);
            if launcher_shown {
                return;
            }
            if let Some(w) = app_h.get_webview_window("quick") {
                if w.is_visible().unwrap_or(false) {
                    tracing::warn!(
                        "activation-watch: quick launcher ordered-in while \
                                 dismissed — parking it"
                    );
                    quick::park_quick(&app_h);
                }
            }
        });
    }
    if let Some(win) = app.get_webview_window("quick") {
        let win_for_hide = win.clone();
        win.on_window_event(move |event| {
            if let host::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = win_for_hide.hide();
            }
        });
    }

    // The app menu lives in the Electron main process;
    // their clicks come back through `electron_app_event`.

    // Screen-context collection (Rewind-like). Export the recall-log path
    // so the `screen-recall` pi extension (which inherits this env) can
    // read it, then start the background capture loop. Off by default;
    // gated on the user toggle, so this is a cheap poll until enabled.
    std::env::set_var("CETUS_SCREEN_LOG", capture::recall_log_path(&app_data_dir));
    capture::spawn(app.state::<AppState>().store.clone(), app_data_dir.clone());

    // Ambient text context (Littlebird-like AX collector) — the text-mode
    // sibling of the capture loop above. Same contract: off by default,
    // cheap toggle poll until enabled. Own bundle id keeps cetus from
    // observing its own windows.
    ambient::spawn(
        app.state::<AppState>().store.clone(),
        app.config().identifier.clone(),
    );

    // Keep pi's agent dir isolated from the user's personal ~/.pi.
    let pi_agent_dir = app_data_dir.join("pi-agent");
    std::fs::create_dir_all(&pi_agent_dir).ok();
    std::env::set_var("PI_CODING_AGENT_DIR", &pi_agent_dir);

    // Custom model providers (Settings → Models): publish
    // `<app_data>/custom-models.json` + its path so the custom-models
    // pi extension registers each configured provider at spawn.
    // Registration happens at startup, so changes recycle idle pis
    // (see custom_models.rs) rather than hot-reloading.
    std::env::set_var(
        "CETUS_MODELS_CONFIG",
        custom_models::config_path(&app_data_dir),
    );
    custom_models::export_config(&app_data_dir, &app.state::<AppState>().store);

    // Frost the frameless quick panel and let it ride along to whatever
    // Space is active when the launcher fires. macOS-only; elsewhere the
    // window is just a plain transparent popup.
    #[cfg(target_os = "macos")]
    {
        // Keep cetus out of App Nap so a long-idle window doesn't come
        // back with throttled timers for a beat when you switch to it.
        panel::prevent_app_nap();
        // NO vibrancy on the main window: the DOM shell paints an opaque
        // bg-sidebar over the full window, so a behind-window blur was
        // invisible — while still making WindowServer recompute a
        // window-sized blur every time anything behind cetus repainted
        // (steady multi-10% GPU with the window open on a busy desktop).
        // Occlusion throttling stays enabled for the same reason: with
        // an opaque DOM there is no bare-vibrancy flash to hide, so let
        // the webview be throttled whenever the window is covered.
        if let Some(win) = app.get_webview_window("quick") {
            // Vibrancy is a BrowserWindow option on the Electron side.
            // Turn it into a non-activating NSPanel: shows on the
            // user's current Space and types without activating cetus.
            // Setup runs on the main thread, where AppKit is safe.
            if let Ok(ptr) = win.ns_window() {
                panel::configure(ptr);
                // It starts ordered out from config. Do not present it
                // until the launcher gesture supplies the correct Space
                // and cursor screen.
            }
        }
        // The region-select ("snip") overlay: same non-activating,
        // key-capable panel treatment as the launcher (Esc must reach
        // its webview), but no vibrancy — it's a transparent sheet the
        // user drags a selection on. Sized to the target screen at
        // gesture time (see snip.rs).
        if let Some(win) = app.get_webview_window("snip") {
            if let Ok(ptr) = win.ns_window() {
                panel::configure(ptr);
            }
        }
        hotkey::spawn_listener(app.handle().clone(), quick_runtime);
    }
    // Register the persistent notification delegate so a clicked banner
    // opens its conversation. Setup runs on the main thread (AppKit-safe).
    notify::init(app.handle());
    // Register the user's summon hotkey (if any) now the plugin is up.
    apply_summon_hotkey(app.handle(), &quick_settings.summon_hotkey);
    // Check for an app update in the background. When auto-update is on
    // it downloads silently (installed on quit or restart); when off it
    // only surfaces a passive "update-available" toast. Release builds
    // only — dev never self-updates.
    #[cfg(not(debug_assertions))]
    {
        updater::clear_legacy_ready_marker(app.handle());
        let updater_handle = app.handle().clone();
        host::async_runtime::spawn(updater::startup_check(
            updater_handle,
            quick_settings.auto_update,
        ));
        updater::spawn_periodic_checks(app.handle().clone());
        updater::spawn_idle_restart(app.handle().clone());
    }

    // Renderer-footprint time series for the log files: the main
    // webview's memory has ratcheted to multi-GB over a day of use
    // (2026-08-15 investigation), and log-file curves are how the
    // compositing-layer A/B in Settings → Appearance gets judged.
    #[cfg(target_os = "macos")]
    {
        let probe_handle = app.handle().clone();
        host::async_runtime::spawn(async move {
            let mut tick = tokio::time::interval(std::time::Duration::from_secs(300));
            tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
            loop {
                tick.tick().await;
                let report = resources::webview_footprint_report(&probe_handle);
                if !report.is_empty() {
                    tracing::info!("webview memory: {report}");
                }
            }
        });
    }
    Ok(())
}

/// App-level events from the Electron main process: menu clicks, Dock
/// reopen, and the final exit. Returns true when the event was handled.
pub fn electron_app_event(app: &AppHandle, kind: &str, payload: &serde_json::Value) -> bool {
    match kind {
        "menu" => match payload.as_str().unwrap_or_default() {
            "view_reload" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.reload();
                }
                true
            }
            "app_quit" => {
                request_quit(app);
                true
            }
            _ => false,
        },
        // cetus is resident: closing the window only hides it. A macOS dock
        // click (Reopen) with nothing visible should bring the main window
        // back, matching standard app behavior.
        "reopen" => {
            let has_visible_windows = payload
                .get("hasVisibleWindows")
                .and_then(serde_json::Value::as_bool)
                .unwrap_or(false);
            #[cfg(target_os = "macos")]
            if !has_visible_windows || main_is_parked() {
                // A launcher gesture can momentarily activate cetus before
                // its non-activating panel is on screen, which macOS may
                // deliver as a reopen — don't let that yank the (hidden)
                // main window up. A real dock click has no recent gesture.
                let recent_launch = {
                    let st = app.state::<AppState>();
                    let last = st
                        .quick
                        .last_open_ms
                        .load(std::sync::atomic::Ordering::Relaxed);
                    last > 0 && store::now_ms() - last < 1500
                };
                if !recent_launch {
                    focus_main(app);
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = has_visible_windows;
            true
        }
        "notification_click" => {
            let cid = payload
                .get("conversationId")
                .and_then(serde_json::Value::as_str)
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            notify::activated(app, cid);
            true
        }
        // Persist the main window's last size/position on quit (Cmd+Q,
        // dock-quit). Reads the cached on-screen geometry, so a quit
        // while the window is parked off-screen still saves the real values.
        "exit" => {
            window_geom::flush(&app.state::<AppState>().store);
            app.state::<terminal::TerminalRuntime>().shutdown_all();
            // The sessions killed below take their in-flight turns with
            // them — no outcome will ever settle, so persist the
            // interruption first (synchronous rusqlite write; the process
            // is exiting and spawned tasks wouldn't run).
            let _ = app.state::<AppState>().store.mark_running_interrupted();
            app.state::<AppState>().kill_all_cli_sessions();
            // Last: swap in a downloaded update before the process exits.
            updater::apply_pending_update();
            true
        }
        _ => false,
    }
}
