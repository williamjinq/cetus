//! App-side plumbing for CLI-agent and native ACP backends: the persisted
//! settings blob, per-turn image attachments, and small transcript helpers.
//! The process orchestration itself lives in
//! [`cetus_bridge::cli_agent`]; the command wiring in [`crate::commands`].

mod history;
#[cfg(test)]
mod tests;
pub(crate) use history::*;
mod side_chat;
pub(crate) use side_chat::*;
mod turns;
pub(crate) use turns::*;
mod catalog;
pub(crate) use catalog::*;

use crate::store::{now_ms, Conversation, Store};
use crate::AppState;
use anyhow::Context;
use host::{AppHandle, Emitter, Manager, State};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::BufReader;
use tokio::process::Command as TokioCommand;

/// Persisted switches, one JSON blob in `app_settings` (mirrors AgentSettings).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CliAgentSettings {
    /// Pass the CLIs' skip-approvals flags (`--dangerously-skip-permissions` /
    /// `--dangerously-bypass-approvals-and-sandbox`). Defaults ON: a headless
    /// turn has no way to answer an interactive prompt, so without it claude
    /// silently denies every command execution. The settings page exposes the
    /// switch for users who prefer the CLIs' own sandboxed modes.
    pub bypass_approvals: bool,
    /// Run each conversation in its own git worktree/branch (the
    /// Superset/Conductor pattern) instead of the workspace's working tree.
    /// Defaults OFF: most users expect the agent to edit the checkout they're
    /// looking at, like running the CLI in a terminal. A conversation that
    /// already has a worktree keeps it regardless — switching cwd mid-
    /// conversation would break the CLIs' session resume.
    pub isolate_in_worktree: bool,
    /// Ask Claude Code for its predicted next prompt after each turn, shown
    /// as grey text in an empty composer (Tab accepts). Defaults ON; read when
    /// a conversation's claude process spawns.
    pub prompt_suggestions: bool,
    /// Expose each runtime in the pickers; [`normalize_runtime_order`] keeps at
    /// least one on.
    pub claude_code_enabled: bool,
    pub codex_enabled: bool,
    pub opencode_enabled: bool,
    pub grok_enabled: bool,
    pub kimi_enabled: bool,
    pub antigravity_enabled: bool,
    pub dsh_enabled: bool,
    /// Picker order over runtime ids and preset ids, interleaved. Unknown ids
    /// are discarded; runtimes and presets missing from the list are appended.
    pub runtime_order: Vec<String>,
    /// User-defined runtime presets: a runtime pinned to one model/effort
    /// combination. Selecting a preset never mutates it.
    pub runtime_presets: Vec<RuntimePreset>,
}

/// One saved runtime + model/effort combination, shown alongside plain
/// runtimes in pickers. `id` is an opaque unique key referenced from
/// `runtime_order`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct RuntimePreset {
    pub id: String,
    pub backend: String,
    pub model: String,
    pub effort: String,
}

impl Default for CliAgentSettings {
    fn default() -> Self {
        Self {
            bypass_approvals: true,
            isolate_in_worktree: false,
            prompt_suggestions: true,
            claude_code_enabled: true,
            codex_enabled: true,
            opencode_enabled: true,
            grok_enabled: true,
            kimi_enabled: true,
            antigravity_enabled: true,
            dsh_enabled: true,
            runtime_order: vec![
                "claude-code".into(),
                "codex".into(),
                "opencode".into(),
                "grok".into(),
                "kimi".into(),
                "antigravity".into(),
                "dsh".into(),
            ],
            runtime_presets: Vec::new(),
        }
    }
}

impl CliAgentSettings {
    /// Whether `backend` is switched on in Settings › Runtimes. Unknown ids
    /// are not this setting's to veto.
    pub fn runtime_enabled(&self, backend: &str) -> bool {
        match backend {
            "claude-code" => self.claude_code_enabled,
            "codex" => self.codex_enabled,
            "opencode" => self.opencode_enabled,
            "grok" => self.grok_enabled,
            "kimi" => self.kimi_enabled,
            "antigravity" => self.antigravity_enabled,
            "dsh" => self.dsh_enabled,
            _ => true,
        }
    }
}

/// The runtime new work gets when nobody picked one: the first one in the
/// user's order that is switched on and installed.
pub fn default_runtime(store: &Store) -> String {
    let settings = load_settings(store);
    settings
        .runtime_order
        .iter()
        .filter(|id| settings.runtime_enabled(id))
        .filter_map(|id| cetus_bridge::cli_agent::CliBackend::from_id(id))
        .find(|b| executable_on_path(b.default_bin()))
        .unwrap_or(cetus_bridge::cli_agent::CliBackend::ClaudeCode)
        .as_str()
        .to_string()
}

#[host::command]
pub async fn get_default_runtime(state: State<'_, AppState>) -> Result<String, String> {
    Ok(default_runtime(&state.store))
}

/// A runtime id from outside (dialog, CLI, phone) as its stored form. Empty
/// means the default.
pub fn resolve_runtime(store: &Store, id: &str) -> Result<String, String> {
    match id.trim() {
        "" => Ok(default_runtime(store)),
        id => cetus_bridge::cli_agent::CliBackend::from_id(id)
            .map(|b| b.as_str().to_string())
            .ok_or_else(|| format!("unknown runtime: {id}")),
    }
}

const SETTINGS_KEY: &str = "cli_agents";
const RUNTIME_IDS: [&str; 7] = [
    "claude-code",
    "codex",
    "opencode",
    "grok",
    "kimi",
    "antigravity",
    "dsh",
];

pub fn load_settings(store: &Store) -> CliAgentSettings {
    let mut settings = store
        .get_setting(SETTINGS_KEY)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default();
    normalize_runtime_order(&mut settings);
    settings
}

fn normalize_runtime_order(settings: &mut CliAgentSettings) {
    // Presets must reference a real runtime and carry a usable id;
    // anything else is dropped before the order references it.
    settings
        .runtime_presets
        .retain(|preset| !preset.id.is_empty() && RUNTIME_IDS.contains(&preset.backend.as_str()));
    let preset_ids: Vec<&str> = settings
        .runtime_presets
        .iter()
        .map(|preset| preset.id.as_str())
        .collect();
    let mut normalized = Vec::with_capacity(RUNTIME_IDS.len() + preset_ids.len());
    for id in settings
        .runtime_order
        .iter()
        .map(String::as_str)
        .chain(RUNTIME_IDS)
        .chain(preset_ids.iter().copied())
    {
        if (RUNTIME_IDS.contains(&id) || preset_ids.contains(&id))
            && !normalized.iter().any(|saved| saved == id)
        {
            normalized.push(id.to_string());
        }
    }
    settings.runtime_order = normalized;
    // Pickers fall back to the first enabled runtime, so one must exist. A
    // blob with everything off gets Claude Code back.
    if !RUNTIME_IDS.iter().any(|id| settings.runtime_enabled(id)) {
        settings.claude_code_enabled = true;
    }
}

pub(crate) fn save_settings(store: &Store, s: &CliAgentSettings) -> anyhow::Result<()> {
    store.set_setting(SETTINGS_KEY, &serde_json::to_string(s)?)?;
    Ok(())
}

#[host::command]
pub async fn get_cli_agent_settings(
    state: State<'_, AppState>,
) -> Result<CliAgentSettings, String> {
    Ok(load_settings(&state.store))
}

#[host::command]
pub async fn set_cli_agent_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    mut settings: CliAgentSettings,
) -> Result<(), String> {
    normalize_runtime_order(&mut settings);
    save_settings(&state.store, &settings).map_err(|e| e.to_string())?;
    app.emit("cli-agent-settings-changed", &settings)
        .map_err(|e| e.to_string())
}

/// Answer a claude `control_request` (permission prompt / AskUserQuestion)
/// surfaced in the chat as a `cli_control_request` event. `response` is the
/// inner permission result — `{"behavior":"allow","updatedInput":{...}}` or
/// `{"behavior":"deny","message":"..."}` — written to the running turn's stdin.
///
/// A control request can arrive with NO turn registered: a Monitor/subagent
/// completion wakes the CLI into a self-started continuation turn, and from
/// Cetus's perspective the previous turn already settled. The persistent
/// session child is still alive and reading stdin, so fall back to writing
/// the response there — otherwise the answer is lost and the CLI blocks on
/// the unanswered request forever.
#[host::command]
pub async fn cli_control_respond(
    state: State<'_, AppState>,
    id: String,
    request_id: Value,
    response: Value,
    source: Option<String>,
    install_plugin_id: Option<String>,
) -> Result<(), String> {
    // "dsh" is the pre-0.1.2 bridge's source tag; dsh now answers through the
    // generic ACP path like every other ACP runtime.
    if matches!(source.as_deref(), Some("acp") | Some("dsh")) {
        use cetus_bridge::cli_agent::AcpPermissionAnswer;
        let behavior = response.get("behavior").and_then(Value::as_str);
        let accepted = response
            .get("action")
            .and_then(Value::as_str)
            .is_some_and(|action| action == "accept");
        let answer = match behavior {
            Some("allow_always") => AcpPermissionAnswer::AllowAlways,
            Some("allow") => AcpPermissionAnswer::AllowOnce,
            _ if accepted => AcpPermissionAnswer::AllowOnce,
            _ => AcpPermissionAnswer::Reject,
        };
        return state
            .acp_session(&id)
            .ok_or_else(|| "ACP session is no longer running".to_string())?
            .respond_permission_answer(request_id, answer)
            .map_err(|error| error.to_string());
    }
    if source.as_deref() == Some("codex") {
        let session = state
            .codex_session(&id)
            .ok_or_else(|| "Codex app-server session is no longer running".to_string())?;
        if let Some(plugin_id) = install_plugin_id {
            let (plugin_name, marketplace_name) = plugin_id
                .rsplit_once('@')
                .filter(|(plugin, marketplace)| !plugin.is_empty() && !marketplace.is_empty())
                .ok_or_else(|| format!("invalid Codex plugin id: {plugin_id}"))?;
            return session
                .install_plugin_and_respond(
                    request_id,
                    response,
                    plugin_name.to_string(),
                    marketplace_name.to_string(),
                )
                .await
                .map_err(|e| e.to_string());
        }
        return session
            .respond_to_server_request(request_id, response)
            .map_err(|e| e.to_string());
    }

    let request_id = request_id
        .as_str()
        .ok_or_else(|| "Claude control request id must be a string".to_string())?;
    let line = cetus_bridge::cli_agent::claude_control_response_line(request_id, &response);
    let sent = match state.cli_send_input(&id, line.clone()) {
        Ok(()) => Ok(()),
        Err(turn_err) => match state.claude_session(&id) {
            Some(session) => session.input(line).map_err(|e| e.to_string()),
            None => Err(turn_err),
        },
    };
    if sent.is_ok() {
        // claude never confirms an answer on its stream (codex does), so
        // announce it here: whichever client didn't answer — the Mac window,
        // a phone, the remote approvals queue — drops its card too.
        let _ = state.handle.emit(
            "app-event",
            crate::app_event::AppEvent::from(cetus_bridge::bridge::RuntimeEvent::Protocol {
                conversation_id: Some(id.clone()),
                event: serde_json::json!({
                    "type": "cli_control_resolved",
                    "requestId": request_id,
                }),
            }),
        );
    }
    sent
}
