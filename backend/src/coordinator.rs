//! Thread managers ("coordinators"): which conversation manages each folder's
//! threads, which threads it started, and which runtime does the managing.
//!
//! A manager is an ordinary conversation on the runtime the user picked in the
//! Threads view, plus a brief (`coordinator_brief.md`) in its system prompt.
//! It works threads through `cetus thread …` like any other session can.
//! Sessions are owned by the frontend, which answers those calls
//! ([`crate::app_event::AppEvent::CoordinatorToolRequest`]) with
//! [`coordinator_cli_respond`].
//!
//! Stored as JSON blobs in `app_settings`: a handful of ids per folder, not
//! worth a table.

use crate::store::Store;
use crate::AppState;
use host::{AppHandle, Emitter, State};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tokio::sync::oneshot;

const SETTING_KEY: &str = "coordinator_registry";

/// Serializes read-modify-write: a coordinator often starts several threads
/// in one turn, and their link calls arrive concurrently.
static WRITE: Mutex<()> = Mutex::new(());

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct CoordinatorRegistry {
    /// Folder (workspace dir) → coordinator conversation id.
    #[serde(default)]
    pub coordinators: HashMap<String, String>,
    /// Thread conversation id → the coordinator that started it.
    #[serde(default)]
    pub threads: HashMap<String, String>,
    /// Earlier coordinators a folder has since replaced. Their threads are
    /// still Cetus's.
    #[serde(default)]
    pub retired: Vec<String>,
    /// Conversation id → the list the user put it in, overriding where it was
    /// started (the rule lives in src/lib/coordinator.ts `threadTester`).
    #[serde(default)]
    pub placement: HashMap<String, Placement>,
}

/// Which list a conversation belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Placement {
    Chat,
    Threads,
}

pub fn load(store: &Store) -> CoordinatorRegistry {
    store
        .get_setting(SETTING_KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn save(store: &Store, reg: &CoordinatorRegistry) -> Result<(), String> {
    let raw = serde_json::to_string(reg).map_err(|e| e.to_string())?;
    store
        .set_setting(SETTING_KEY, &raw)
        .map_err(|e| e.to_string())
}

impl CoordinatorRegistry {
    /// Whether a conversation is listed under Threads rather than Chat: the
    /// same rule as `threadTester` in src/lib/coordinator.ts.
    fn is_thread(&self, id: &str) -> bool {
        let mut seen = HashSet::new();
        let mut at = id;
        while seen.insert(at) {
            if let Some(placed) = self.placement.get(at) {
                return *placed == Placement::Threads;
            }
            if self
                .coordinators
                .values()
                .chain(&self.retired)
                .any(|c| c == at)
            {
                return at != id;
            }
            match self.threads.get(at) {
                Some(parent) => at = parent,
                None => return false,
            }
        }
        false
    }
}

/// A thread's fork is a thread too.
pub fn place_fork(store: &Store, source_id: &str, fork_id: &str) -> Result<(), String> {
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut reg = load(store);
    if !reg.is_thread(source_id) {
        return Ok(());
    }
    reg.placement
        .insert(fork_id.to_string(), Placement::Threads);
    save(store, &reg)
}

/// Whether `conv_id` is some folder's thread manager.
pub fn is_coordinator(store: &Store, conv_id: &str) -> bool {
    load(store).coordinators.values().any(|id| id == conv_id)
}

/// The agent every folder's threads are managed by.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadManager {
    pub backend: String,
    /// Empty = the runtime's own default.
    #[serde(default)]
    pub cli_model: String,
    #[serde(default)]
    pub cli_effort: String,
}

const MANAGER_KEY: &str = "thread_manager";

/// The user's pick, or their default runtime until they make one. Routing is
/// light work, so Claude Code manages on Sonnet unless told otherwise.
pub fn load_manager(store: &Store) -> ThreadManager {
    let picked = store
        .get_setting(MANAGER_KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok());
    picked.unwrap_or_else(|| {
        let backend = crate::cli_backend::default_runtime(store);
        let cli_model = match backend.as_str() {
            "claude-code" => "sonnet".to_string(),
            _ => String::new(),
        };
        ThreadManager {
            backend,
            cli_model,
            cli_effort: String::new(),
        }
    })
}

#[host::command]
pub async fn get_thread_manager(state: State<'_, AppState>) -> Result<ThreadManager, String> {
    Ok(load_manager(&state.store))
}

/// Change who manages threads, in every folder. Idle managers move over now
/// and keep their conversation; a busy one moves before its next message.
#[host::command]
pub async fn set_thread_manager(
    state: State<'_, AppState>,
    mut manager: ThreadManager,
) -> Result<ThreadManager, String> {
    manager.backend = crate::cli_backend::resolve_runtime(&state.store, &manager.backend)?;
    let raw = serde_json::to_string(&manager).map_err(|e| e.to_string())?;
    state
        .store
        .set_setting(MANAGER_KEY, &raw)
        .map_err(|e| e.to_string())?;
    for id in load(&state.store).coordinators.values() {
        sync_manager(&state, id)?;
    }
    Ok(manager)
}

/// The hint each live manager session was started with, to notice edits.
fn briefed() -> &'static Mutex<HashMap<String, String>> {
    static BRIEFED: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    BRIEFED.get_or_init(Default::default)
}

/// Bring a manager conversation in line with the setting and the current
/// brief. A no-op for other conversations and while a turn is running. Its
/// session restarts on change; the next turn resumes with the history.
pub fn sync_manager(state: &AppState, conv_id: &str) -> Result<(), String> {
    if !is_coordinator(&state.store, conv_id) || state.cli_turn_active(conv_id) {
        return Ok(());
    }
    let Some(conv) = state.store.get(conv_id).map_err(|e| e.to_string())? else {
        return Ok(());
    };
    let want = load_manager(&state.store);
    let moved = conv.backend != want.backend;
    let retuned = conv.cli_model != want.cli_model || conv.cli_effort != want.cli_effort;
    let rebriefed = briefed()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .get(conv_id)
        .is_some_and(|sent| *sent != agent_hint(state, conv_id));
    if !(moved || retuned || rebriefed) {
        return Ok(());
    }
    let store = &state.store;
    if moved {
        store
            .switch_backend(conv_id, &want.backend, conv.updated_at)
            .map_err(|e| e.to_string())?;
    }
    if moved || retuned {
        store
            .set_cli_model(conv_id, &want.cli_model, &want.cli_effort, conv.updated_at)
            .map_err(|e| e.to_string())?;
    }
    state.kill_claude_session(conv_id);
    state.kill_codex_session(conv_id);
    state.kill_acp_session(conv_id);
    if let Ok(Some(conversation)) = store.get(conv_id) {
        let _ = state.handle().emit(
            "app-event",
            crate::app_event::AppEvent::ConversationUpdated { conversation },
        );
    }
    Ok(())
}

/// What a session is told about running inside Cetus: the CLI, plus the brief
/// and the user's standing instructions when it manages threads.
pub fn agent_hint(state: &AppState, conv_id: &str) -> String {
    let remote = matches!(state.store.get(conv_id), Ok(Some(c))
        if cetus_bridge::remote::parse_remote_workspace(&c.workspace_dir).is_some());
    if !is_coordinator(&state.store, conv_id) {
        // The CLI and its socket are on this Mac, not on the SSH host.
        return if remote {
            "You are running over SSH inside Cetus, a desktop agent app.".to_string()
        } else {
            crate::control::AGENT_HINT.to_string()
        };
    }
    let mut hint = format!(
        "{}\n\n{}",
        crate::control::AGENT_HINT,
        include_str!("coordinator_brief.md")
    );
    if remote {
        hint.push_str(
            "\nThis folder is on a remote host that only threads can reach. You run on the \
             user's Mac, so hand every task that needs its files to a thread.\n",
        );
    }
    let instructions =
        std::fs::read_to_string(instructions_path(&state.app_data_dir)).unwrap_or_default();
    if !instructions.trim().is_empty() {
        hint.push_str(&format!(
            "\n## The user's standing instructions\n\nThey override this brief. Apply them to \
             every `cetus thread start`: if they say which runtime or model a kind of work should \
             use, pass `--runtime` and `--model` accordingly.\n\n\
             <standing-instructions>\n{}\n</standing-instructions>\n",
            instructions.trim()
        ));
    }
    hint
}

/// Remember what a manager session is being started with.
pub fn note_briefed(state: &AppState, conv_id: &str, hint: &str) {
    if is_coordinator(&state.store, conv_id) {
        briefed()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(conv_id.to_string(), hint.to_string());
    }
}

/// The user's standing instructions for the thread manager (e.g. which runtime
/// and model to give which kind of thread).
pub fn instructions_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("coordinator-instructions.md")
}

#[host::command]
pub async fn coordinator_instructions(state: State<'_, AppState>) -> Result<String, String> {
    Ok(std::fs::read_to_string(instructions_path(&state.app_data_dir)).unwrap_or_default())
}

#[host::command]
pub async fn set_coordinator_instructions(
    state: State<'_, AppState>,
    text: String,
) -> Result<(), String> {
    let path = instructions_path(&state.app_data_dir);
    let text = text.trim();
    if text.is_empty() {
        match std::fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    } else {
        std::fs::write(&path, format!("{text}\n")).map_err(|e| e.to_string())
    }
}

#[host::command]
pub async fn coordinator_registry(
    state: State<'_, AppState>,
) -> Result<CoordinatorRegistry, String> {
    Ok(load(&state.store))
}

/// Re-key coordinators after their folder moved on disk.
pub fn rebase_workspace(store: &Store, from: &str, to: &str) -> Result<(), String> {
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut reg = load(store);
    let moved: Vec<String> = reg
        .coordinators
        .keys()
        .filter(|dir| *dir == from || dir.strip_prefix(from).is_some_and(|r| r.starts_with('/')))
        .cloned()
        .collect();
    if moved.is_empty() {
        return Ok(());
    }
    for old in moved {
        if let Some(id) = reg.coordinators.remove(&old) {
            reg.coordinators
                .insert(format!("{to}{}", &old[from.len()..]), id);
        }
    }
    save(store, &reg)
}

/// Make `conversation_id` the coordinator for `workspace_dir`, replacing any
/// earlier one (its threads stay linked to it).
#[host::command]
pub async fn coordinator_register(
    state: State<'_, AppState>,
    workspace_dir: String,
    conversation_id: String,
) -> Result<CoordinatorRegistry, String> {
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut reg = load(&state.store);
    if let Some(old) = reg
        .coordinators
        .insert(workspace_dir, conversation_id.clone())
    {
        if old != conversation_id && !reg.retired.contains(&old) {
            reg.retired.push(old);
        }
    }
    save(&state.store, &reg)?;
    sync_manager(&state, &conversation_id)?;
    Ok(reg)
}

/// Put a conversation in the Chat or the Threads list.
#[host::command]
pub async fn coordinator_place(
    state: State<'_, AppState>,
    conversation_id: String,
    placement: Placement,
) -> Result<CoordinatorRegistry, String> {
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut reg = load(&state.store);
    reg.placement.insert(conversation_id, placement);
    save(&state.store, &reg)?;
    Ok(reg)
}

#[host::command]
pub async fn coordinator_link_thread(
    state: State<'_, AppState>,
    thread_id: String,
    coordinator_id: String,
) -> Result<CoordinatorRegistry, String> {
    let _guard = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut reg = load(&state.store);
    reg.threads.insert(thread_id, coordinator_id);
    save(&state.store, &reg)?;
    Ok(reg)
}

/// Starting a thread can wait on a cold runtime spawn.
const CLI_TIMEOUT: Duration = Duration::from_secs(120);

type Pending = Mutex<HashMap<String, oneshot::Sender<String>>>;

fn pending() -> &'static Pending {
    static PENDING: OnceLock<Pending> = OnceLock::new();
    PENDING.get_or_init(Default::default)
}

/// One `cetus thread …` call from conversation `conv_id`: hand it to the
/// frontend (which owns sessions) and wait for its JSON reply.
pub async fn cli_request(
    app: &AppHandle,
    conv_id: &str,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let request_id = uuid::Uuid::new_v4().to_string();
    let (tx, rx) = oneshot::channel();
    pending()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(request_id.clone(), tx);
    let emitted = app.emit(
        "app-event",
        crate::app_event::AppEvent::CoordinatorToolRequest {
            conversation_id: conv_id.to_string(),
            request_id: request_id.clone(),
            params,
        },
    );
    let reply = match emitted {
        Err(e) => Err(e.to_string()),
        Ok(()) => match tokio::time::timeout(CLI_TIMEOUT, rx).await {
            Ok(Ok(raw)) => serde_json::from_str(&raw).map_err(|e| e.to_string()),
            Ok(Err(_)) => Err("Cetus dropped the request".to_string()),
            Err(_) => Err("timed out waiting for Cetus".to_string()),
        },
    };
    pending()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&request_id);
    reply
}

#[host::command]
pub async fn coordinator_cli_respond(request_id: String, value: String) -> Result<(), String> {
    let tx = pending()
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&request_id)
        .ok_or_else(|| format!("no pending thread request {request_id}"))?;
    tx.send(value)
        .map_err(|_| "the CLI caller is gone".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_round_trips_and_tolerates_missing_fields() {
        let reg: CoordinatorRegistry = serde_json::from_str("{}").unwrap();
        assert!(reg.coordinators.is_empty() && reg.threads.is_empty());

        let mut reg = CoordinatorRegistry::default();
        reg.coordinators.insert("/w".into(), "c1".into());
        reg.threads.insert("t1".into(), "c1".into());
        reg.placement.insert("t1".into(), Placement::Chat);
        let back: CoordinatorRegistry =
            serde_json::from_str(&serde_json::to_string(&reg).unwrap()).unwrap();
        assert_eq!(back.coordinators["/w"], "c1");
        assert_eq!(back.threads["t1"], "c1");
        assert_eq!(back.placement["t1"], Placement::Chat);
        assert!(serde_json::to_string(&reg)
            .unwrap()
            .contains(r#""t1":"chat""#));
    }

    #[test]
    fn threads_follow_whoever_started_them() {
        let mut reg = CoordinatorRegistry::default();
        reg.coordinators.insert("/w".into(), "c1".into());
        reg.retired.push("c0".into());
        for (thread, parent) in [
            ("t1", "c1"),
            ("t2", "t1"),
            ("t0", "c0"),
            ("s1", "chat"),
            ("a", "b"),
            ("b", "a"),
        ] {
            reg.threads.insert(thread.into(), parent.into());
        }
        for id in ["t1", "t2", "t0"] {
            assert!(reg.is_thread(id), "{id}");
        }
        for id in ["c1", "chat", "s1", "a"] {
            assert!(!reg.is_thread(id), "{id}");
        }
        reg.placement.insert("t1".into(), Placement::Chat);
        reg.placement.insert("chat".into(), Placement::Threads);
        assert!(!reg.is_thread("t2"));
        assert!(reg.is_thread("s1"));
    }

    #[test]
    fn the_manager_defaults_to_the_users_first_runtime_and_keeps_a_pick() {
        let path = std::env::temp_dir().join(format!("cetus-mgr-{}.db", uuid::Uuid::new_v4()));
        let store = Store::open(&path).unwrap();
        let default = load_manager(&store);
        assert_eq!(default.backend, crate::cli_backend::default_runtime(&store));

        store
            .set_setting(MANAGER_KEY, r#"{"backend":"opencode","cliModel":"x/y"}"#)
            .unwrap();
        assert_eq!(
            load_manager(&store),
            ThreadManager {
                backend: "opencode".into(),
                cli_model: "x/y".into(),
                cli_effort: String::new(),
            }
        );
        assert!(crate::cli_backend::resolve_runtime(&store, "pi").is_err());
        assert_eq!(
            crate::cli_backend::resolve_runtime(&store, "").unwrap(),
            default.backend
        );
        let _ = std::fs::remove_file(path);
    }
}
