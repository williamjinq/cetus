//! Global quick-launch panel: settings, screen capture, and the commands that
//! wire the frameless "quick" window to the main window.
//!
//! The launcher gesture itself (double / both ⌘) is detected natively on macOS
//! in `hotkey.rs`; this module owns everything that isn't the raw key tap.

mod permissions;
pub(crate) use permissions::*;
mod panel;
pub(crate) use panel::*;
mod screenshot;
pub(crate) use screenshot::*;

use crate::AppState;
use host::{AppHandle, Emitter, Manager, State};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU32, AtomicU8, Ordering};
use std::sync::Arc;

/// Persisted launcher preferences. Stored as one JSON blob in `app_settings`
/// under [`SETTINGS_KEY`] so the panel (a separate webview) and the Rust gesture
/// listener read the same source of truth.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickSettings {
    /// Master switch for the global gesture.
    pub enabled: bool,
    /// Gesture that opens the launcher *without* a screenshot. One of
    /// "off" | "both_cmd" (hold both ⌘) | "both_opt" (hold both ⌥) |
    /// "double_cmd" (double-tap ⌘) | "double_opt" (double-tap right ⌥). Defaults to
    /// hold both ⌘.
    #[serde(default = "default_gesture_plain")]
    pub gesture_plain: String,
    /// Gesture that opens the launcher *with* a screenshot attached. Same option
    /// set as `gesture_plain`. Off by default; the compact launcher can attach a
    /// screenshot interactively.
    #[serde(default = "default_gesture_shot")]
    pub gesture_shot: String,
    /// Optional configurable global hotkey that brings the main cetus window to
    /// the front (switching to its Space/desktop if it's on another one). A
    /// accelerator string, e.g. "Cmd+Shift+K"; empty = no hotkey. Unlike
    /// the ⌘-gesture this is a real OS hotkey (no Accessibility needed).
    #[serde(default)]
    pub summon_hotkey: String,
    /// "new" (always a fresh conversation) | "last" (continue the latest one).
    pub session_mode: String,

    /// Register cetus as a macOS login item so it starts (in the background) when the
    /// user logs in. Off by default. Applied via the host's autostart plugin every
    /// time settings are saved, so the OS login item tracks this flag.
    #[serde(default)]
    pub launch_on_startup: bool,
    /// Silently check for and download app updates in the background, then
    /// apply them on quit or with an idle relaunch (see `updater`). On by
    /// default. The periodic checks and the idle restart re-read it, so a
    /// toggle takes effect without a relaunch. Release builds only.
    #[serde(default = "default_true")]
    pub auto_update: bool,
    /// Ask before quitting (Cmd+Q / menu Quit). On by default so a
    /// stray Cmd+Q next to Cmd+W can't silently kill every running agent
    /// session. Read at quit time, so toggling takes effect immediately.
    #[serde(default = "default_true")]
    pub confirm_quit: bool,
    /// Keep the Mac from idle-sleeping while an agent turn is in flight
    /// (system sleep only — the display still sleeps and locks). On by
    /// default; applied immediately via `awake`.
    #[serde(default = "default_true")]
    pub keep_awake_while_working: bool,
}

fn default_true() -> bool {
    true
}

fn default_gesture_plain() -> String {
    "both_cmd".into()
}

fn default_gesture_shot() -> String {
    "off".into()
}

impl Default for QuickSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            gesture_plain: default_gesture_plain(),
            gesture_shot: default_gesture_shot(),
            summon_hotkey: String::new(),
            session_mode: "new".into(),
            launch_on_startup: false,
            auto_update: true,
            confirm_quit: true,
            keep_awake_while_working: true,
        }
    }
}

const SETTINGS_KEY: &str = "quick_launch";

pub fn load_settings(store: &crate::store::Store) -> QuickSettings {
    store
        .get_setting(SETTINGS_KEY)
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_settings(store: &crate::store::Store, s: &QuickSettings) -> anyhow::Result<()> {
    let json = serde_json::to_string(s)?;
    store.set_setting(SETTINGS_KEY, &json)?;
    Ok(())
}

/// Move installations that still have the exact old shortcut set onto the new
/// collision-free grammar. Any customization opts the user out: defaults must
/// never overwrite a deliberate binding.
pub fn migrate_shortcut_defaults(store: &crate::store::Store) {
    const MARKER: &str = "shortcut_defaults_v3_migrated";
    if matches!(store.get_setting(MARKER), Ok(Some(_))) {
        return;
    }
    let mut settings = load_settings(store);
    if apply_shortcut_defaults_v3(&mut settings) {
        if let Err(error) = save_settings(store, &settings) {
            tracing::warn!("shortcut defaults migration failed: {error}");
            return;
        }
        tracing::info!("shortcut defaults migration: launcher=both Cmd");
    }
    let _ = store.set_setting(MARKER, "1");
}

fn apply_shortcut_defaults_v3(settings: &mut QuickSettings) -> bool {
    let untouched_old_defaults =
        settings.gesture_plain == "both_cmd" && settings.gesture_shot == "both_opt";
    if !untouched_old_defaults {
        return false;
    }
    settings.gesture_shot = "off".into();
    true
}

// ---- Gesture runtime ------------------------------------------------------

/// What a detected gesture should do. Each supported gesture (both-⌘,
/// both-⌥, double-⌘, double-right-⌥) is independently mapped from the two
/// per-function assignments (`gesture_plain` / `gesture_shot`).
pub const ACT_NONE: u8 = 0;
pub const ACT_PLAIN: u8 = 1; // open the launcher without a screenshot
pub const ACT_SHOT: u8 = 2; // open the launcher with a screenshot

/// Resolve the per-function gesture assignments into a per-gesture action
/// table: `(both_cmd, both_opt, double_cmd, double_opt)`. The screenshot
/// action wins a collision, though the settings UI prevents duplicates.
pub fn gesture_actions(s: &QuickSettings) -> (u8, u8, u8, u8) {
    fn assign(g: &str, act: u8, bcmd: &mut u8, bopt: &mut u8, dcmd: &mut u8, dopt: &mut u8) {
        match g {
            "both_cmd" => *bcmd = act,
            "both_opt" => *bopt = act,
            "double_cmd" => *dcmd = act,
            "double_opt" => *dopt = act,
            _ => {}
        }
    }
    let (mut bcmd, mut bopt, mut dcmd, mut dopt) = (ACT_NONE, ACT_NONE, ACT_NONE, ACT_NONE);
    assign(
        &s.gesture_plain,
        ACT_PLAIN,
        &mut bcmd,
        &mut bopt,
        &mut dcmd,
        &mut dopt,
    );
    assign(
        &s.gesture_shot,
        ACT_SHOT,
        &mut bcmd,
        &mut bopt,
        &mut dcmd,
        &mut dopt,
    );
    (bcmd, bopt, dcmd, dopt)
}

/// Lock-free view of the launcher config shared with the native key-tap thread,
/// so toggling the gesture / disabling the launcher in settings takes effect
/// live without rebuilding the tap.
#[derive(Clone)]
pub struct QuickRuntime {
    pub enabled: Arc<AtomicBool>,
    /// Per-gesture action ([`ACT_NONE`] | [`ACT_PLAIN`] | [`ACT_SHOT`]), read
    /// live by the key-tap thread so reassigning gestures in settings takes
    /// effect without rebuilding the tap.
    pub act_both: Arc<AtomicU8>,
    pub act_both_opt: Arc<AtomicU8>,
    pub act_double_cmd: Arc<AtomicU8>,
    pub act_double_opt: Arc<AtomicU8>,
    /// True while `quick_recapture_screenshot` has the panel hidden, so the
    /// gesture listener doesn't read that hidden state as "closed" and pop a
    /// second panel on top of the in-flight re-capture.
    pub recapturing: Arc<AtomicBool>,
    /// Whether the launcher is currently presented (vs. parked off-screen). The
    /// panel is kept warm by parking, not hiding (see [`crate::panel::park`]), so
    /// the OS window stays ordered-in even when dismissed — `is_visible()` can no
    /// longer tell "open" from "closed". This flag is the source of truth the
    /// gesture toggle reads instead.
    pub shown: Arc<AtomicBool>,
    /// Epoch-ms of the last launcher open. The macOS reopen handler reads it to
    /// tell a gesture-driven activation apart from a real dock click, so the
    /// launcher never drags the hidden main window up. 0 = never opened.
    pub last_open_ms: Arc<AtomicI64>,
    /// True while the region-select ("snip") overlay is up, between
    /// `snip::begin` and the finish/cancel command. The gesture listener reads
    /// it so a second contextful gesture cancels the snip instead of stacking
    /// a launcher on top of the overlay.
    pub snip_active: Arc<AtomicBool>,
    /// Overlay frame + pre-focus context stashed by `snip::begin` for the
    /// overlay's `snip_finish` command. Written on the main thread before the
    /// overlay presents, so the finish command always sees it populated.
    pub snip_stash: Arc<std::sync::Mutex<Option<crate::snip::SnipStash>>>,
    /// Main-window zoom (⌘+/⌘−) as a percentage, reported by the panel's
    /// webview on mount and whenever it changes. The launcher's logical window
    /// size scales with it so a zoomed-in UI doesn't clip inside a fixed box.
    pub scale_pct: Arc<AtomicU32>,
    /// Launcher content height in CSS px at 100% zoom, reported by the panel
    /// as its input/attachments grow. 0 = unknown (use the compact base).
    pub content_height: Arc<AtomicU32>,
}

impl QuickRuntime {
    pub fn from_settings(s: &QuickSettings) -> Self {
        let (bcmd, bopt, dcmd, dopt) = gesture_actions(s);
        Self {
            enabled: Arc::new(AtomicBool::new(s.enabled)),
            act_both: Arc::new(AtomicU8::new(bcmd)),
            act_both_opt: Arc::new(AtomicU8::new(bopt)),
            act_double_cmd: Arc::new(AtomicU8::new(dcmd)),
            act_double_opt: Arc::new(AtomicU8::new(dopt)),
            recapturing: Arc::new(AtomicBool::new(false)),
            shown: Arc::new(AtomicBool::new(false)),
            last_open_ms: Arc::new(AtomicI64::new(0)),
            snip_active: Arc::new(AtomicBool::new(false)),
            snip_stash: Arc::new(std::sync::Mutex::new(None)),
            scale_pct: Arc::new(AtomicU32::new(100)),
            content_height: Arc::new(AtomicU32::new(0)),
        }
    }

    fn apply(&self, s: &QuickSettings) {
        self.enabled.store(s.enabled, Ordering::Relaxed);
        let (bcmd, bopt, dcmd, dopt) = gesture_actions(s);
        self.act_both.store(bcmd, Ordering::Relaxed);
        self.act_both_opt.store(bopt, Ordering::Relaxed);
        self.act_double_cmd.store(dcmd, Ordering::Relaxed);
        self.act_double_opt.store(dopt, Ordering::Relaxed);
    }
}

// ---- Screen Recording permission (macOS) ----------------------------------

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
}

// ---- Commands -------------------------------------------------------------

#[host::command]
pub async fn get_quick_settings(state: State<'_, AppState>) -> Result<QuickSettings, String> {
    Ok(load_settings(&state.store))
}

#[host::command]
pub async fn set_quick_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: QuickSettings,
) -> Result<(), String> {
    save_settings(&state.store, &settings).map_err(|e| e.to_string())?;
    state.quick.apply(&settings);
    // The summon hotkey is a real OS shortcut (not part of the ⌘-gesture tap),
    // so re-register it whenever settings change — no restart needed.
    crate::apply_summon_hotkey(&app, &settings.summon_hotkey);
    // Keep the OS login item in sync with the toggle.
    crate::apply_launch_on_startup(&app, settings.launch_on_startup);
    // Drops or takes the idle-sleep hold right away if work is in flight.
    crate::awake::set_work_pref(settings.keep_awake_while_working);
    Ok(())
}

/// Hide the panel, grab the screen, restore the panel. Used when the user flips
/// the screenshot toggle ON after opening (the eager open-time capture only
/// runs when screenshot-by-default is set).
#[host::command]
pub async fn quick_recapture_screenshot(
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<Option<Screenshot>, String> {
    let recapturing = state.quick.recapturing.clone();
    recapturing.store(true, Ordering::Relaxed);
    let win = app.get_webview_window("quick");
    if let Some(w) = &win {
        let _ = w.hide();
    }
    // Window order-out is async and unbounded under load; give the compositor
    // room to actually drop the panel (and its vibrancy view) before we shoot
    // so the translucent panel isn't baked into the screenshot.
    tokio::time::sleep(std::time::Duration::from_millis(250)).await;
    let shot = host::async_runtime::spawn_blocking(capture_screenshot)
        .await
        .map_err(|e| e.to_string())?;
    if let Some(w) = &win {
        let _ = w.show();
        let _ = w.set_focus();
    }
    recapturing.store(false, Ordering::Relaxed);
    Ok(shot)
}

/// Dismiss the launcher. Clears the `shown` flag and, on macOS, orders the native
/// panel fully out on the main thread so it cannot interfere with Mission
/// Control's ordering of the main window; elsewhere, use the window's hide path.
pub(crate) fn park_quick(app: &AppHandle) {
    let state = app.state::<AppState>();
    // Mid re-capture the panel is intentionally hidden; the focus loss (and any
    // outside click landing in that sub-second gap) must not park it.
    if state.quick.recapturing.load(Ordering::Relaxed) {
        return;
    }
    state.quick.shown.store(false, Ordering::Relaxed);
    #[cfg(target_os = "macos")]
    {
        let app2 = app.clone();
        let _ = app.run_on_main_thread(move || {
            // Drop the outside-click monitor first — the panel is going away, so
            // it must stop listening (and never fire against a parked window).
            crate::panel::remove_outside_click_monitor();
            if let Some(w) = app2.get_webview_window("quick") {
                if let Ok(ptr) = w.ns_window() {
                    crate::panel::park(ptr);
                }
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    {
        if let Some(win) = app.get_webview_window("quick") {
            let _ = win.hide();
        }
    }
}

/// Dismiss the panel without submitting (Esc / blur).
#[host::command]
pub async fn quick_dismiss(app: AppHandle) -> Result<(), String> {
    park_quick(&app);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickSubmit {
    pub text: String,
    pub image: Option<Screenshot>,
    #[serde(default)]
    pub attachments: Vec<serde_json::Value>,
    pub session_mode: String,
    /// Repo the launched task should run in; None → main window's default.
    pub workspace_dir: Option<String>,
    /// Ambient context (frontmost app / browser URL / selection) the user kept
    /// on the panel. None when no screenshot rode along or all chips were removed.
    #[serde(default)]
    pub context: Option<crate::ocr::AmbientContext>,
    /// Coding-agent runtime chosen in the launcher.
    pub backend: String,
    /// CLI backends' model override; empty → the CLI's own default.
    #[serde(default)]
    pub cli_model: String,
    #[serde(default)]
    pub cli_effort: String,
    /// "Create more" mode: launch the task in the background and keep the
    /// panel up (and the main window where it is) so the next prompt can be
    /// typed right away.
    #[serde(default)]
    pub keep_open: bool,
    /// Bring the main app forward after sending, unless Create more is enabled.
    #[serde(default = "default_true")]
    pub open_main: bool,
}

/// Hand the captured prompt to the main window, optionally bring it forward,
/// and hide the panel unless Create more is enabled. The main window owns
/// conversation create/reuse and the optimistic user-bubble render, so we just
/// forward the payload as a `quick-launch` event.
#[host::command]
pub async fn quick_submit(app: AppHandle, payload: QuickSubmit) -> Result<(), String> {
    let _ = app.emit_to(
        "main",
        "quick-launch",
        serde_json::json!({
            "text": payload.text,
            "image": payload.image,
            "attachments": payload.attachments,
            "sessionMode": payload.session_mode,
            "workspaceDir": payload.workspace_dir,
            "context": payload.context,
            "backend": payload.backend,
            "cliModel": payload.cli_model,
            "cliEffort": payload.cli_effort,
        }),
    );
    if payload.keep_open {
        return Ok(());
    }
    // Routes through `focus_main` so a parked (warm off-screen) main window is
    // restored to its real position before it's brought forward.
    if payload.open_main {
        crate::focus_main(&app);
    }
    park_quick(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        apply_shortcut_defaults_v3, gesture_actions, QuickSettings, ACT_NONE, ACT_PLAIN, ACT_SHOT,
    };

    #[test]
    fn default_gestures_are_collision_free() {
        let settings = QuickSettings::default();
        let actions = gesture_actions(&settings);
        // both Cmd, both Option, double Cmd, double right Option
        assert_eq!(actions, (ACT_PLAIN, ACT_NONE, ACT_NONE, ACT_NONE));
    }

    #[test]
    fn screenshot_gesture_maps_independently() {
        let settings = QuickSettings {
            gesture_shot: "both_opt".into(),
            ..Default::default()
        };
        assert_eq!(
            gesture_actions(&settings),
            (ACT_PLAIN, ACT_SHOT, ACT_NONE, ACT_NONE)
        );
    }

    #[test]
    fn migrates_only_the_untouched_old_shortcut_set() {
        let mut old = QuickSettings {
            gesture_shot: "both_opt".into(),
            ..Default::default()
        };
        assert!(apply_shortcut_defaults_v3(&mut old));
        assert_eq!(old.gesture_shot, "off");

        let mut customized = old.clone();
        customized.gesture_plain = "double_cmd".into();
        assert!(!apply_shortcut_defaults_v3(&mut customized));
        assert_eq!(customized.gesture_plain, "double_cmd");
    }
}
