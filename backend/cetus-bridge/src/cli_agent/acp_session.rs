use super::dsh::{
    dsh_config_updates, dsh_dotenv, dsh_home, dsh_prepare_runtime, dsh_require_supported_version,
};
use super::opencode_permissions::{approval_card, OpenCodePermissions};
use super::{acp_commands_event, CliBackend, CliRunOpts, CliTurnOutcome, EventTranslator};
use crate::bridge::EventSink;
use crate::bridge::RuntimeEvent;
use anyhow::{Context, Result};
use futures_util::stream::{BoxStream, StreamExt};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command as TokioCommand;

/// A usable title from a `session/list` entry or `session_info_update`.
/// OpenCode calls a session "New session - <date>" until it has named it.
fn acp_title(info: &Value) -> Option<String> {
    let title = info.get("title")?.as_str()?.trim();
    (!title.is_empty() && !title.starts_with("New session")).then(|| title.to_string())
}

fn title_event(title: &str) -> Value {
    json!({ "type": "session_title", "title": title })
}

/// Optional local credentials are scoped to Antigravity child processes only.
/// This file is deliberately outside the checkout and never logged.
fn configure_antigravity(command: &mut TokioCommand) -> Option<String> {
    let home = std::env::var_os("HOME").map(PathBuf::from)?;
    let path = home.join(".config/cetus/antigravity/env.json");
    if let Ok(raw) = std::fs::read_to_string(path) {
        if let Ok(env) = serde_json::from_str::<HashMap<String, String>>(&raw) {
            for (key, value) in env {
                if matches!(
                    key.as_str(),
                    "GEMINI_API_KEY"
                        | "GOOGLE_API_KEY"
                        | "GOOGLE_CLOUD_PROJECT"
                        | "GOOGLE_CLOUD_LOCATION"
                        | "GOOGLE_APPLICATION_CREDENTIALS"
                        | "GOOGLE_GEMINI_BASE_URL"
                ) {
                    command.env(key, value);
                }
            }
        }
    }
    let raw = std::fs::read_to_string(home.join(".gemini/antigravity-cli/settings.json")).ok()?;
    let settings: Value = serde_json::from_str(&raw).ok()?;
    let method = settings.pointer("/auth/type")?.as_str()?;
    matches!(method, "agent-platform" | "gemini-api-key").then(|| method.to_string())
}

fn acp_config_option<'a>(state: &'a Value, id: &str) -> Option<&'a Value> {
    state
        .get("configOptions")?
        .as_array()?
        .iter()
        .find(|v| v["id"] == id)
}

/// Translate 0.5.9's combined ids only against ids/labels the agent advertises.
pub(super) fn antigravity_selection(
    state: &Value,
    model: Option<&str>,
    effort: Option<&str>,
) -> (Option<String>, Option<String>) {
    let options = acp_config_option(state, "model").and_then(|v| v["options"].as_array());
    let mut selected_model = model.map(str::to_string);
    let mut selected_effort = effort.map(str::to_string);
    if let (Some(raw), Some(options)) = (model, options) {
        if !options.iter().any(|v| v["value"] == raw) {
            if let Some((base, level)) = options
                .iter()
                .filter_map(|v| {
                    let base = v["value"].as_str()?;
                    let level = raw.strip_prefix(&format!("{base}-"))?;
                    matches!(level, "low" | "medium" | "high" | "xhigh" | "max")
                        .then_some((base, level))
                })
                .next()
            {
                selected_model = Some(base.into());
                if selected_effort.is_none() {
                    selected_effort = Some(level.into());
                }
            } else if let Some(label) = state
                .pointer("/models/availableModels")
                .and_then(Value::as_array)
                .and_then(|rows| rows.iter().find(|v| v["modelId"] == raw))
                .and_then(|v| v["name"].as_str())
            {
                if let Some(row) = options.iter().find(|v| v["name"] == label) {
                    selected_model = row["value"].as_str().map(str::to_string);
                }
            }
        }
    }
    (selected_model, selected_effort)
}

async fn set_acp_tuning(
    backend: CliBackend,
    stdin: &mut tokio::process::ChildStdin,
    reader: &mut tokio::io::Lines<BufReader<tokio::process::ChildStdout>>,
    session_id: &str,
    state: &Value,
    opts: &CliRunOpts,
) -> Result<()> {
    let (model, effort) = if backend == CliBackend::Antigravity {
        antigravity_selection(state, opts.model.as_deref(), opts.effort.as_deref())
    } else {
        (opts.model.clone(), opts.effort.clone())
    };
    let effort_id = if backend == CliBackend::OpenCode {
        "effort"
    } else {
        "thought_level"
    };
    let mut updated = state.clone();
    if let Some(model) = model {
        updated = acp_handshake_request(
            stdin,
            reader,
            4,
            "session/set_config_option",
            json!({ "sessionId": session_id, "configId": "model", "value": model }),
        )
        .await?;
    }
    if let Some(effort) = effort {
        let allowed = acp_config_option(&updated, effort_id)
            .and_then(|v| v["options"].as_array())
            .is_some_and(|rows| rows.iter().any(|v| v["value"] == effort));
        anyhow::ensure!(
            allowed,
            "{} does not support effort {effort} for the selected model",
            backend.as_str()
        );
        acp_handshake_request(
            stdin,
            reader,
            5,
            "session/set_config_option",
            json!({ "sessionId": session_id, "configId": effort_id, "value": effort }),
        )
        .await?;
    }
    Ok(())
}

/// Catalog probe uses the same auth and environment as real sessions. No model
/// request is made. Close the empty session before terminating the process.
pub async fn probe_antigravity_catalog() -> Result<Value> {
    probe_config_catalog(CliBackend::Antigravity).await
}

pub async fn probe_opencode_catalog() -> Result<Value> {
    probe_config_catalog(CliBackend::OpenCode).await
}

async fn probe_config_catalog(backend: CliBackend) -> Result<Value> {
    let effort_id = if backend == CliBackend::OpenCode {
        "effort"
    } else {
        "thought_level"
    };
    let mut command = TokioCommand::new(backend.default_bin());
    command
        .arg("acp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let auth = if backend == CliBackend::Antigravity {
        configure_antigravity(&mut command)
    } else {
        None
    };
    let mut child = command.spawn()?;
    let mut stdin = child.stdin.take().context("missing stdin")?;
    let mut reader = BufReader::new(child.stdout.take().context("missing stdout")?).lines();
    acp_handshake_request(
        &mut stdin,
        &mut reader,
        1,
        "initialize",
        json!({
            "protocolVersion": 1, "clientCapabilities": {},
            "clientInfo": { "name": "cetus", "version": env!("CARGO_PKG_VERSION") }
        }),
    )
    .await?;
    if let Some(method) = auth {
        acp_handshake_request(
            &mut stdin,
            &mut reader,
            2,
            "authenticate",
            json!({ "methodId": method }),
        )
        .await?;
    }
    let mut result = acp_handshake_request(
        &mut stdin,
        &mut reader,
        3,
        "session/new",
        json!({ "cwd": std::env::temp_dir(), "mcpServers": [] }),
    )
    .await?;
    let id = result["sessionId"]
        .as_str()
        .context("missing session id")?
        .to_string();
    let options = acp_config_option(&result, "model")
        .and_then(|v| v["options"].as_array())
        .context("missing ACP model options")?
        .clone();
    let mut models = Vec::new();
    for (index, option) in options.iter().enumerate() {
        let model = option["value"].as_str().context("missing model value")?;
        let state = acp_handshake_request(
            &mut stdin,
            &mut reader,
            10 + index as u64,
            "session/set_config_option",
            json!({ "sessionId": id, "configId": "model", "value": model }),
        )
        .await?;
        let thinking = acp_config_option(&state, effort_id);
        models.push(json!({
            "id": model, "label": option["name"],
            "aliases": result.pointer("/models/availableModels").and_then(Value::as_array)
                .map(|rows| rows.iter().filter_map(|v| v["modelId"].as_str())
                    .filter(|raw| antigravity_selection(&result, Some(raw), None).0.as_deref() == Some(model))
                    .collect::<Vec<_>>()).unwrap_or_default(),
            "efforts": thinking.and_then(|v| v["options"].as_array()).map(|rows|
                rows.iter().filter_map(|v| v["value"].as_str()).collect::<Vec<_>>()).unwrap_or_default(),
            "defaultEffort": thinking.and_then(|v| v["currentValue"].as_str()),
        }));
    }
    result["cetusModels"] = json!(models);
    let _ = acp_handshake_request(
        &mut stdin,
        &mut reader,
        1000,
        "session/close",
        json!({ "sessionId": id }),
    )
    .await;
    let _ = child.kill().await;
    Ok(result)
}

/// Slash catalog (commands + skills) an ACP runtime announces for `cwd`, read
/// before any conversation exists. ACP agents publish it only through an
/// `available_commands_update` after `session/new`, so open an empty session,
/// wait for that notification, then close it. No model request is made.
pub async fn probe_acp_commands(backend: CliBackend, cwd: &Path) -> Result<Vec<Value>> {
    anyhow::ensure!(
        matches!(
            backend,
            CliBackend::OpenCode | CliBackend::Grok | CliBackend::Kimi | CliBackend::Antigravity
        ),
        "{} has no ACP command probe",
        backend.as_str()
    );
    let mut command = TokioCommand::new(backend.default_bin());
    command
        .args(backend.acp_args())
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    let auth = if backend == CliBackend::Antigravity {
        configure_antigravity(&mut command)
    } else {
        None
    };
    let mut child = command.spawn()?;
    let mut stdin = child.stdin.take().context("missing stdin")?;
    let mut reader = BufReader::new(child.stdout.take().context("missing stdout")?).lines();
    acp_handshake_request(
        &mut stdin,
        &mut reader,
        1,
        "initialize",
        json!({
            "protocolVersion": 1, "clientCapabilities": {},
            "clientInfo": { "name": "cetus", "version": env!("CARGO_PKG_VERSION") }
        }),
    )
    .await?;
    if let Some(method) = auth {
        acp_handshake_request(
            &mut stdin,
            &mut reader,
            2,
            "authenticate",
            json!({ "methodId": method }),
        )
        .await?;
    }
    // Read session/new by hand: the catalog notification can land before or
    // after its response, and the shared handshake helper drops notifications.
    acp_write(
        &mut stdin,
        &json!({ "jsonrpc": "2.0", "id": 3, "method": "session/new",
                 "params": { "cwd": cwd, "mcpServers": [] } }),
    )
    .await
    .context("failed to write ACP session/new request")?;
    let mut session_id: Option<String> = None;
    let mut commands: Option<Vec<Value>> = None;
    // Generous before the session exists (cold start); short afterwards, since
    // agents announce the catalog right after session/new.
    let mut deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    while commands.is_none() {
        let Ok(line) = tokio::time::timeout_at(deadline, reader.next_line()).await else {
            break;
        };
        let Some(line) = line? else { break };
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if value.get("id").and_then(Value::as_u64) == Some(3) && value.get("method").is_none() {
            if let Some(error) = value.get("error") {
                anyhow::bail!("ACP session/new failed: {error}");
            }
            session_id = value
                .pointer("/result/sessionId")
                .and_then(Value::as_str)
                .map(str::to_string);
            deadline = tokio::time::Instant::now() + Duration::from_secs(5);
            continue;
        }
        if value.get("method").is_some() && value.get("id").is_some() {
            acp_decline_request(&mut stdin, &value).await;
            continue;
        }
        let update = value.pointer("/params/update");
        if update
            .and_then(|u| u.get("sessionUpdate"))
            .and_then(Value::as_str)
            == Some("available_commands_update")
        {
            let event = acp_commands_event(update.unwrap_or(&Value::Null));
            commands = event["commands"].as_array().cloned();
        }
    }
    if let Some(id) = session_id {
        let _ = tokio::time::timeout(
            Duration::from_secs(2),
            acp_handshake_request(
                &mut stdin,
                &mut reader,
                1000,
                "session/close",
                json!({ "sessionId": id }),
            ),
        )
        .await;
    }
    let _ = child.kill().await;
    commands.context("ACP agent announced no command catalog")
}

/// One persistent native-ACP process and session. OpenCode, Grok Build and
/// Kimi differ only in argv; their wire behavior is handled here.
#[derive(Clone)]
pub struct AcpSessionHandle {
    tx: tokio::sync::mpsc::UnboundedSender<AcpSessionCommand>,
    // Counts OpenCode prompts awaiting a response, including accepted commands
    // that the session loop has yet to write.
    // Settlement and steer admission must agree on who owns a late prompt.
    opencode_pending_prompts: Option<Arc<std::sync::Mutex<usize>>>,
}

enum AcpSessionCommand {
    StartTurn {
        prompt: String,
        images: Vec<(String, String)>,
        sink: Arc<dyn EventSink>,
        outcome: tokio::sync::oneshot::Sender<CliTurnOutcome>,
    },
    Steer {
        prompt: String,
        images: Vec<(String, String)>,
        message: Value,
    },
    RespondPermission {
        request_id: Value,
        answer: AcpPermissionAnswer,
    },
    Abort,
    Shutdown,
}

impl AcpSessionHandle {
    pub fn start_turn(
        &self,
        prompt: String,
        images: Vec<(String, String)>,
        sink: Arc<dyn EventSink>,
    ) -> Result<tokio::sync::oneshot::Receiver<CliTurnOutcome>> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let mut pending = self
            .opencode_pending_prompts
            .as_ref()
            .map(|count| count.lock().unwrap());
        anyhow::ensure!(
            !pending.as_deref().is_some_and(|count| *count > 0),
            "OpenCode turn already running"
        );
        self.tx
            .send(AcpSessionCommand::StartTurn {
                prompt,
                images,
                sink,
                outcome: tx,
            })
            .map_err(|_| anyhow::anyhow!("ACP session has exited"))?;
        if let Some(count) = pending.as_mut() {
            **count = 1;
        }
        Ok(rx)
    }

    pub fn try_steer(
        &self,
        prompt: String,
        images: Vec<(String, String)>,
        message: Value,
    ) -> Result<bool> {
        let Some(count) = &self.opencode_pending_prompts else {
            return Ok(false);
        };
        let mut count = count.lock().unwrap();
        if *count == 0 {
            return Ok(false);
        }
        self.tx
            .send(AcpSessionCommand::Steer {
                prompt,
                images,
                message,
            })
            .map_err(|_| anyhow::anyhow!("OpenCode session has exited"))?;
        *count += 1;
        Ok(true)
    }

    pub fn respond_permission(&self, request_id: Value, allow: bool) -> Result<()> {
        let answer = if allow {
            AcpPermissionAnswer::AllowOnce
        } else {
            AcpPermissionAnswer::Reject
        };
        self.respond_permission_answer(request_id, answer)
    }

    pub fn respond_permission_answer(
        &self,
        request_id: Value,
        answer: AcpPermissionAnswer,
    ) -> Result<()> {
        self.tx
            .send(AcpSessionCommand::RespondPermission { request_id, answer })
            .map_err(|_| anyhow::anyhow!("ACP session has exited"))
    }

    pub fn abort(&self) {
        let _ = self.tx.send(AcpSessionCommand::Abort);
    }

    pub fn shutdown(&self) {
        let _ = self.tx.send(AcpSessionCommand::Shutdown);
    }

    pub fn is_alive(&self) -> bool {
        !self.tx.is_closed()
    }
}

struct ActiveAcpTurn {
    child_permissions: Option<BoxStream<'static, Result<Vec<Value>>>>,
    shown_permissions: HashSet<String>,
    prompt_ids: HashSet<u64>,
    prompt_error: Option<String>,
    sink: Arc<dyn EventSink>,
    outcome: tokio::sync::oneshot::Sender<CliTurnOutcome>,
    translator: EventTranslator,
}

fn emit_protocol(sink: &Arc<dyn EventSink>, conversation_id: &Option<String>, events: Vec<Value>) {
    for event in events {
        sink.emit(RuntimeEvent::Protocol {
            conversation_id: conversation_id.clone(),
            event,
        });
    }
}

async fn acp_prompt(
    stdin: &mut tokio::process::ChildStdin,
    session: &str,
    id: u64,
    prompt: String,
    images: Vec<(String, String)>,
) -> std::io::Result<()> {
    let mut blocks = vec![json!({"type":"text", "text":prompt})];
    blocks.extend(
        images
            .into_iter()
            .map(|(mime_type, data)| json!({"type":"image", "mimeType":mime_type, "data":data})),
    );
    acp_write(
        stdin,
        &json!({"jsonrpc":"2.0", "method":"session/prompt", "id":id,
        "params":{"sessionId":session, "prompt":blocks}}),
    )
    .await
}

async fn acp_write(stdin: &mut tokio::process::ChildStdin, value: &Value) -> std::io::Result<()> {
    stdin.write_all(value.to_string().as_bytes()).await?;
    stdin.write_all(b"\n").await?;
    stdin.flush().await
}

/// Answer a reverse request we can't route — one arriving mid-handshake, or a
/// permission prompt with no turn to show it on. Silence would block the agent
/// forever, so permission prompts get a protocol-level `cancelled` and anything
/// else (we advertise no filesystem/terminal capabilities) a "method not
/// found".
async fn acp_decline_request(stdin: &mut tokio::process::ChildStdin, request: &Value) {
    let Some(id) = request.get("id") else { return };
    let response =
        if request.get("method").and_then(Value::as_str) == Some("session/request_permission") {
            json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": { "outcome": { "outcome": "cancelled" } }
            })
        } else {
            json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32601, "message": "Unsupported ACP client method" }
            })
        };
    let _ = acp_write(stdin, &response).await;
}

async fn acp_handshake_request(
    stdin: &mut tokio::process::ChildStdin,
    reader: &mut tokio::io::Lines<BufReader<tokio::process::ChildStdout>>,
    id: u64,
    method: &str,
    params: Value,
) -> Result<Value> {
    acp_write(
        stdin,
        &json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }),
    )
    .await
    .with_context(|| format!("failed to write ACP {method} request"))?;
    loop {
        let line = tokio::time::timeout(Duration::from_secs(30), reader.next_line())
            .await
            .with_context(|| format!("ACP {method} timed out"))??
            .ok_or_else(|| anyhow::anyhow!("ACP process exited during {method}"))?;
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if value.get("id").and_then(Value::as_u64) != Some(id) {
            // Notifications (session/load replays its history through them) are
            // ignored, but a *request* must be answered or the agent stalls
            // before it ever reaches its first turn.
            if value.get("method").is_some() && value.get("id").is_some() {
                acp_decline_request(stdin, &value).await;
            }
            continue;
        }
        if let Some(error) = value.get("error") {
            anyhow::bail!("ACP {method} failed: {error}");
        }
        return Ok(value.get("result").cloned().unwrap_or(Value::Null));
    }
}

/// How the user answered a `session/request_permission`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AcpPermissionAnswer {
    AllowOnce,
    /// "Always allow": the agent's standing-grant option when it offers one,
    /// else a one-time allow — never more than the user asked for.
    AllowAlways,
    Reject,
}

/// The option id matching the user's answer. For a plain Allow, once-scoped
/// kinds win over always-scoped ones so a single Allow can never silently
/// become a standing grant. There is deliberately NO "just take the first
/// option" fallback: an agent that offers nothing matching the answer must get
/// `cancelled`, because guessing here would turn a Deny into an Allow.
fn acp_allow_option(params: &Value, answer: AcpPermissionAnswer) -> Option<Value> {
    let options = params.get("options")?.as_array()?;
    let wanted: &[&str] = match answer {
        AcpPermissionAnswer::AllowOnce => &["allow_once", "allow"],
        AcpPermissionAnswer::AllowAlways => &["allow_always", "allow_once", "allow"],
        AcpPermissionAnswer::Reject => &["reject_once", "reject"],
    };
    wanted
        .iter()
        .find_map(|prefix| {
            options.iter().find(|option| {
                option
                    .get("kind")
                    .and_then(Value::as_str)
                    .is_some_and(|kind| kind.starts_with(prefix))
            })
        })
        .and_then(|option| option.get("optionId").cloned())
}

/// A `session/prompt` reply carries why the agent stopped. `end_turn` and
/// `cancelled` are normal; the rest end the turn with nothing rendered, so
/// surface them instead of showing an empty answer.
pub(super) fn acp_stop_reason_error(response: &Value) -> Option<String> {
    match response
        .pointer("/result/stopReason")
        .and_then(Value::as_str)?
    {
        "end_turn" | "cancelled" => None,
        "refusal" => Some("The agent declined to continue this turn.".to_string()),
        "max_tokens" => Some("The agent stopped: token limit reached.".to_string()),
        "max_turn_requests" => {
            Some("The agent stopped: too many requests in one turn.".to_string())
        }
        other => Some(format!("The agent stopped early ({other}).")),
    }
}

pub(super) fn acp_permission_response(params: &Value, allow: bool) -> Value {
    let answer = if allow {
        AcpPermissionAnswer::AllowOnce
    } else {
        AcpPermissionAnswer::Reject
    };
    acp_permission_answer_response(params, answer)
}

pub(super) fn acp_permission_answer_response(params: &Value, answer: AcpPermissionAnswer) -> Value {
    match acp_allow_option(params, answer) {
        Some(option_id) => json!({
            "outcome": { "outcome": "selected", "optionId": option_id }
        }),
        None => json!({ "outcome": { "outcome": "cancelled" } }),
    }
}

fn fail_queued_acp_turns(
    rx: &mut tokio::sync::mpsc::UnboundedReceiver<AcpSessionCommand>,
    backend: CliBackend,
    artifact_dir: Option<&Path>,
    cwd: &Path,
    conversation_id: &Option<String>,
    error: &str,
) {
    while let Ok(command) = rx.try_recv() {
        if let AcpSessionCommand::StartTurn { sink, outcome, .. } = command {
            let mut translator = EventTranslator::new(backend);
            if let Some(dir) = artifact_dir {
                translator = translator.with_artifact_storage(dir.to_path_buf(), cwd.to_path_buf());
            }
            emit_protocol(&sink, conversation_id, translator.start());
            emit_protocol(&sink, conversation_id, translator.finish(Some(error)));
            let _ = outcome.send(CliTurnOutcome {
                resume_id: None,
                messages: translator.take_messages(),
                aborted: false,
                streamed: false,
                resume_rejected: false,
                error: Some(error.to_string()),
            });
        }
    }
}

/// Spawn a vendor-native ACP stdio server, initialize it, and keep one session
/// alive across turns. A cold app process loads the saved ACP session id when
/// the agent advertises `loadSession`; when it can't, the session starts empty
/// and `opts.cold_start_preamble` (the Cetus hint plus a transcript handoff,
/// built by the host) rides the first prompt so the context isn't silently
/// lost.
pub fn spawn_acp_session(
    backend: CliBackend,
    bin: &str,
    cwd: &Path,
    artifact_dir: Option<PathBuf>,
    conversation_id: Option<String>,
    extra_env: Vec<(String, String)>,
    opts: CliRunOpts,
) -> Result<AcpSessionHandle> {
    anyhow::ensure!(
        backend.is_acp(),
        "{} is not an ACP backend",
        backend.as_str()
    );
    // Everything below that prepares local files or a loopback port only means
    // something when the CLI runs on this machine.
    let is_remote = crate::remote::parse_remote_workspace(&cwd.to_string_lossy()).is_some();
    let mut args: Vec<String> = backend.acp_args().iter().map(|a| a.to_string()).collect();
    let mut env = Vec::new();
    if backend == CliBackend::Dsh && !is_remote {
        let runtime = dsh_prepare_runtime(&dsh_home())?;
        args.push("--patch".into());
        args.push(
            runtime
                .join("flash.patch.yml")
                .to_string_lossy()
                .into_owned(),
        );
        env.extend(dsh_dotenv());
    }
    env.extend(extra_env);
    let (mut command, translator_cwd) = crate::remote::agent_command(bin, &args, cwd, env);
    command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let opencode = (backend == CliBackend::OpenCode && !is_remote)
        .then(|| OpenCodePermissions::configure(&mut command, cwd))
        .transpose()?;
    let antigravity_auth = if backend == CliBackend::Antigravity && !is_remote {
        configure_antigravity(&mut command)
    } else {
        None
    };
    let mut child = command
        .spawn()
        .with_context(|| format!("failed to launch `{bin} {}`", backend.acp_args().join(" ")))?;
    let mut stdin = child.stdin.take().context("ACP child stdin missing")?;
    let stdout = child.stdout.take().context("ACP child stdout missing")?;
    let stderr = child.stderr.take();
    let cwd_string = translator_cwd.to_string_lossy().into_owned();
    let bin_name = bin.to_string();
    let client_version = opts
        .client_version
        .clone()
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_string());
    let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
    let opencode_pending_prompts =
        (backend == CliBackend::OpenCode).then(|| Arc::new(std::sync::Mutex::new(0)));
    let handle = AcpSessionHandle {
        tx,
        opencode_pending_prompts: opencode_pending_prompts.clone(),
    };

    tokio::spawn(async move {
        // Bounded stderr head: a handshake failure's JSON-RPC error is usually
        // opaque ("bridge disposed"), while the agent already explained itself
        // on stderr (missing package, bad plugin, no credentials). Boot
        // diagnostics come first, so keep the head and drop stack frames.
        let stderr_head = Arc::new(std::sync::Mutex::new(String::new()));
        if let Some(stderr) = stderr {
            let head = stderr_head.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    tracing::debug!("{} ACP stderr: {line}", backend.as_str());
                    let mut text = head.lock().unwrap();
                    if text.len() < 8 * 1024 && !line.trim_start().starts_with("at ") {
                        text.push_str(&line);
                        text.push('\n');
                    }
                }
            });
        }
        let with_stderr = |error: String| {
            // Give the agent a beat to finish writing its boot diagnostics.
            let head = stderr_head.clone();
            async move {
                tokio::time::sleep(Duration::from_millis(300)).await;
                let head = head.lock().unwrap().trim().to_string();
                if head.is_empty() {
                    error
                } else {
                    format!("{error}\n\n{} stderr:\n{head}", backend.as_str())
                }
            }
        };
        let mut reader = BufReader::new(stdout).lines();
        if backend == CliBackend::Dsh && !is_remote {
            if let Err(error) = dsh_require_supported_version(&bin_name).await {
                tracing::warn!("dsh version gate: {error:#}");
                fail_queued_acp_turns(
                    &mut rx,
                    backend,
                    artifact_dir.as_deref(),
                    &translator_cwd,
                    &conversation_id,
                    &format!("{error:#}"),
                );
                let _ = child.start_kill();
                return;
            }
        }
        let init = acp_handshake_request(
            &mut stdin,
            &mut reader,
            1,
            "initialize",
            json!({
                "protocolVersion": 1,
                "clientCapabilities": {
                    "fs": { "readTextFile": false, "writeTextFile": false },
                    "terminal": false
                },
                "clientInfo": { "name": "cetus", "version": client_version }
            }),
        )
        .await;
        let init = match init {
            Ok(value) => value,
            Err(error) => {
                tracing::warn!("{} ACP initialize failed: {error}", backend.as_str());
                let error = with_stderr(error.to_string()).await;
                fail_queued_acp_turns(
                    &mut rx,
                    backend,
                    artifact_dir.as_deref(),
                    &translator_cwd,
                    &conversation_id,
                    &error,
                );
                let _ = child.start_kill();
                return;
            }
        };
        if let Some(method) = antigravity_auth {
            if let Err(error) = acp_handshake_request(
                &mut stdin,
                &mut reader,
                100,
                "authenticate",
                json!({ "methodId": method }),
            )
            .await
            {
                fail_queued_acp_turns(
                    &mut rx,
                    backend,
                    artifact_dir.as_deref(),
                    &translator_cwd,
                    &conversation_id,
                    &format!("Antigravity authentication failed: {error}"),
                );
                let _ = child.start_kill();
                return;
            }
        }
        let can_load = init
            .pointer("/agentCapabilities/loadSession")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        // dsh persists sessions itself and restores one through the ACP
        // `session/resume` extension (advertised under sessionCapabilities)
        // instead of `session/load`; its log comes back without replaying old
        // updates, which is exactly what Cetus wants — the transcript is
        // already on screen.
        let can_resume = init
            .pointer("/agentCapabilities/sessionCapabilities/resume")
            .is_some();
        let grok_default_model = (backend == CliBackend::Grok)
            .then(|| {
                init.pointer("/_meta/modelState/currentModelId")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .flatten();
        let mut session_params = json!({ "cwd": cwd_string, "mcpServers": [] });
        // Grok accepts the initial model on session/new. Reasoning effort is
        // applied below through session/set_model, which is also the only path
        // that updates an existing loaded session.
        if backend == CliBackend::Grok {
            if let Some(model) = opts.model.as_ref() {
                session_params["modelId"] = json!(model);
            }
        }
        let can_list = init
            .pointer("/agentCapabilities/sessionCapabilities/list")
            .is_some_and(|list| !list.is_null());
        let resume_requested = opts.resume.is_some();
        let can_fork = init
            .pointer("/agentCapabilities/sessionCapabilities/fork")
            .is_some_and(|fork| !fork.is_null());
        let resume_method = if opts.fork {
            // Never fall back to loading: that would continue the source.
            can_fork.then_some("session/fork")
        } else if can_load {
            Some("session/load")
        } else if can_resume {
            Some("session/resume")
        } else {
            None
        };
        let loaded = match (resume_method, opts.resume.as_ref()) {
            (Some(method), Some(resume)) => acp_handshake_request(
                &mut stdin,
                &mut reader,
                2,
                method,
                json!({
                    "sessionId": resume,
                    "cwd": cwd_string,
                    "mcpServers": []
                }),
            )
            .await
            .map_err(|error| {
                tracing::warn!("{} ACP {method} failed: {error}", backend.as_str());
                error
            })
            .ok()
            // A fork is only usable under the new id it was given.
            .filter(|value| !opts.fork || value.get("sessionId").is_some_and(Value::is_string)),
            _ => None,
        };
        let loaded_existing = loaded.is_some();
        let session_result = match loaded {
            Some(value) => value,
            None => match acp_handshake_request(
                &mut stdin,
                &mut reader,
                3,
                "session/new",
                session_params,
            )
            .await
            {
                Ok(value) => value,
                Err(error) => {
                    tracing::warn!("{} ACP session/new failed: {error}", backend.as_str());
                    let error = with_stderr(error.to_string()).await;
                    fail_queued_acp_turns(
                        &mut rx,
                        backend,
                        artifact_dir.as_deref(),
                        &translator_cwd,
                        &conversation_id,
                        &error,
                    );
                    let _ = child.start_kill();
                    return;
                }
            },
        };
        let Some(session_id) = session_result
            .get("sessionId")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or_else(|| opts.resume.clone().filter(|_| loaded_existing))
        else {
            tracing::warn!("{} ACP returned no session id", backend.as_str());
            fail_queued_acp_turns(
                &mut rx,
                backend,
                artifact_dir.as_deref(),
                &translator_cwd,
                &conversation_id,
                "ACP returned no session id",
            );
            let _ = child.start_kill();
            return;
        };

        if backend == CliBackend::Grok && (opts.model.is_some() || opts.effort.is_some()) {
            let model_id = opts
                .model
                .clone()
                .or_else(|| {
                    session_result
                        .pointer("/models/currentModelId")
                        .and_then(Value::as_str)
                        .map(str::to_string)
                })
                .or(grok_default_model);
            if let Some(model_id) = model_id {
                let mut params = json!({ "sessionId": session_id, "modelId": model_id });
                if let Some(effort) = opts.effort.as_ref() {
                    params["reasoningEffort"] = json!(effort);
                }
                if let Err(error) =
                    acp_handshake_request(&mut stdin, &mut reader, 4, "session/set_model", params)
                        .await
                {
                    tracing::warn!("Grok ACP session/set_model failed: {error}");
                }
            }
        }

        if matches!(backend, CliBackend::Antigravity | CliBackend::OpenCode) {
            if let Err(error) = set_acp_tuning(
                backend,
                &mut stdin,
                &mut reader,
                &session_id,
                &session_result,
                &opts,
            )
            .await
            {
                fail_queued_acp_turns(
                    &mut rx,
                    backend,
                    artifact_dir.as_deref(),
                    &translator_cwd,
                    &conversation_id,
                    &format!("Could not configure {}: {error}", backend.as_str()),
                );
                let _ = child.start_kill();
                return;
            }
        }

        if backend == CliBackend::Dsh {
            let catalog = session_result
                .get("configOptions")
                .cloned()
                .unwrap_or(Value::Null);
            let updates =
                dsh_config_updates(&catalog, Some("deepseek-flash"), opts.effort.as_deref());
            if !updates.iter().any(|(id, _)| id == "model") {
                fail_queued_acp_turns(
                    &mut rx,
                    backend,
                    artifact_dir.as_deref(),
                    &translator_cwd,
                    &conversation_id,
                    "dsh does not expose deepseek-flash; check its model settings or update dsh.",
                );
                let _ = child.start_kill();
                return;
            }
            for (index, (config_id, value)) in updates.into_iter().enumerate() {
                let params = json!({
                    "sessionId": session_id,
                    "configId": config_id,
                    "value": value,
                });
                if let Err(error) = acp_handshake_request(
                    &mut stdin,
                    &mut reader,
                    5 + index as u64,
                    "session/set_config_option",
                    params,
                )
                .await
                {
                    tracing::warn!("dsh ACP session/set_config_option {config_id} failed: {error}");
                    if config_id == "model" {
                        fail_queued_acp_turns(
                            &mut rx,
                            backend,
                            artifact_dir.as_deref(),
                            &translator_cwd,
                            &conversation_id,
                            &format!("Could not select DeepSeek Flash: {error}"),
                        );
                        let _ = child.start_kill();
                        return;
                    }
                }
            }
        }

        let mut next_id = 10u64;
        let mut active: Option<ActiveAcpTurn> = None;
        // The agent's own title for the session: pushed as `session_info_update`
        // by some, only readable through `session/list` on others (OpenCode).
        let mut title: Option<String> = None;
        let mut title_request: Option<(u64, Arc<dyn EventSink>)> = None;
        let mut permission_params: HashMap<String, Value> = HashMap::new();
        // Announced right after session/new, i.e. before any turn owns a sink.
        // Cached here and replayed on every turn so the composer's slash menu
        // hydrates instead of staying empty.
        let mut commands_event: Option<Value> = None;
        // Only set when a resume token existed but the agent could not load it,
        // so this session really did start from nothing.
        let mut cold_start_preamble = match (loaded_existing, resume_requested) {
            (false, true) => opts.cold_start_preamble.clone(),
            _ => None,
        };
        loop {
            tokio::select! {
                command = rx.recv() => match command {
                    Some(AcpSessionCommand::StartTurn { prompt, images, sink, outcome }) => {
                        if active.is_some() {
                            // begin_cli_turn is supposed to make this
                            // unreachable; report it instead of eating the
                            // prompt if it ever isn't.
                            let mut translator = EventTranslator::new(backend);
                            emit_protocol(&sink, &conversation_id, translator.start());
                            emit_protocol(
                                &sink,
                                &conversation_id,
                                translator.finish(Some("A turn is already running on this ACP session")),
                            );
                            let _ = outcome.send(CliTurnOutcome {
                                resume_id: Some(session_id.clone()),
                                messages: translator.take_messages(),
                                aborted: false,
                                streamed: false,
                                resume_rejected: false,
                                error: None,
                            });
                            continue;
                        }
                        let mut translator = EventTranslator::new(backend);
                        if let Some(dir) = artifact_dir.clone() {
                            translator = translator.with_artifact_storage(dir, translator_cwd.clone());
                        }
                        emit_protocol(&sink, &conversation_id, translator.start());
                        if let Some(event) = commands_event.clone() {
                            emit_protocol(&sink, &conversation_id, vec![event]);
                        }
                        let prompt = match cold_start_preamble.take() {
                            Some(preamble) => format!("{preamble}\n\n{prompt}"),
                            None => prompt,
                        };
                        let request_id = next_id;
                        next_id += 1;
                        if let Err(error) = acp_prompt(&mut stdin, &session_id, request_id, prompt, images).await {
                            let msg = format!("ACP stdin closed: {error}");
                            emit_protocol(
                                &sink,
                                &conversation_id,
                                translator.finish(Some(&msg)),
                            );
                            let streamed = translator.opened;
                            let _ = outcome.send(CliTurnOutcome {
                                resume_id: Some(session_id.clone()),
                                messages: translator.take_messages(),
                                aborted: false,
                                streamed,
                                resume_rejected: false,
                                error: Some(msg),
                            });
                            break;
                        }
                        active = Some(ActiveAcpTurn {
                            child_permissions: opencode.as_ref().map(|server| server.watch(session_id.clone(), opts.bypass_approvals && !opts.ask_before_changes)),
                            shown_permissions: HashSet::new(), prompt_ids: HashSet::from([request_id]),
                            prompt_error: None, sink, outcome, translator,
                        });
                    }
                    Some(AcpSessionCommand::Steer { prompt, images, message }) => {
                        let Some(turn) = active.as_mut() else { continue };
                        let id = next_id;
                        next_id += 1;
                        // OpenCode merges overlapping prompts on the same session into
                        // its running loop. Each RPC still gets its own response.
                        if acp_prompt(&mut stdin, &session_id, id, prompt, images).await.is_err() {
                            break;
                        }
                        turn.prompt_ids.insert(id);
                        turn.translator.queue_steer(message.clone());
                        let mut events = turn.translator.splice_pending_steer();
                        events.push(json!({"type": "message_start", "message": message}));
                        emit_protocol(&turn.sink, &conversation_id, events);
                    }
                    Some(AcpSessionCommand::RespondPermission { request_id, answer }) => {
                        if let (Some(server), Some(turn), Some(id)) = (
                            &opencode, active.as_mut(), request_id.as_str().and_then(|s| s.strip_prefix("opencode-child:"))
                        ) {
                            if turn.shown_permissions.contains(id) {
                                if let Err(error) = server.reply(id, answer).await {
                                    turn.shown_permissions.remove(id);
                                    tracing::warn!("OpenCode child permission reply failed: {error}");
                                    // The next snapshot presents the still-pending card again.
                                }
                            }
                            continue;
                        }
                        let key = request_id.to_string();
                        if let Some(params) = permission_params.remove(&key) {
                            let result = acp_permission_answer_response(&params, answer);
                            let _ = acp_write(
                                &mut stdin,
                                &json!({ "jsonrpc": "2.0", "id": request_id, "result": result }),
                            ).await;
                        }
                    }
                    Some(AcpSessionCommand::Abort) => {
                        let _ = acp_write(
                            &mut stdin,
                            &json!({
                                "jsonrpc": "2.0",
                                "method": "session/cancel",
                                "params": { "sessionId": session_id }
                            }),
                        ).await;
                        permission_params.clear();
                        if let Some(mut turn) = active.take() {
                            let mut pending = opencode_pending_prompts.as_ref().map(|count| count.lock().unwrap());
                            if let Some(count) = pending.as_mut() { **count = 0; }
                            emit_protocol(&turn.sink, &conversation_id, turn.translator.finish(None));
                            let streamed = turn.translator.opened;
                            let _ = turn.outcome.send(CliTurnOutcome {
                                resume_id: Some(session_id.clone()),
                                messages: turn.translator.take_messages(),
                                aborted: true,
                                streamed,
                                resume_rejected: false,
                                error: None,
                            });
                        }
                    }
                    Some(AcpSessionCommand::Shutdown) | None => {
                        let _ = child.start_kill();
                        break;
                    }
                },
                Some(snapshot) = async {
                    match active.as_mut().and_then(|turn| turn.child_permissions.as_mut()) {
                        Some(stream) => stream.next().await,
                        None => std::future::pending().await,
                    }
                } => {
                    let requests = match snapshot {
                        Ok(requests) => requests,
                        Err(error) => {
                            tracing::debug!("OpenCode child permission lookup failed: {error}");
                            continue;
                        }
                    };
                    let turn = active.as_mut().expect("permission stream belongs to active turn");
                    let pending: HashSet<_> = requests.iter().filter_map(|req| req["id"].as_str()).collect();
                    turn.shown_permissions.retain(|id| {
                        if pending.contains(id.as_str()) { return true; }
                        emit_protocol(&turn.sink, &conversation_id, vec![json!({
                            "type": "cli_control_resolved", "requestId": format!("opencode-child:{id}")
                        })]);
                        false
                    });
                    for request in &requests {
                        let Some(id) = request["id"].as_str() else { continue };
                        if turn.shown_permissions.insert(id.to_owned()) {
                            emit_protocol(&turn.sink, &conversation_id, vec![approval_card(id, request)]);
                        }
                    }
                }
                line = reader.next_line() => {
                    let line = match line {
                        Ok(Some(line)) => line,
                        Ok(None) => break,
                        Err(error) => {
                            tracing::warn!("{} ACP stdout failed: {error}", backend.as_str());
                            break;
                        }
                    };
                    let Ok(value) = serde_json::from_str::<Value>(&line) else {
                        tracing::debug!("{} ACP non-JSON stdout: {line}", backend.as_str());
                        continue;
                    };
                    if value.get("method").and_then(Value::as_str) == Some("session/update") {
                        let Some(update) = value.pointer("/params/update") else { continue };
                        // Session-scoped, not turn-scoped: agents announce their
                        // slash commands right after session/new, when no turn
                        // is active yet.
                        if update.get("sessionUpdate").and_then(Value::as_str)
                            == Some("available_commands_update")
                        {
                            commands_event = Some(acp_commands_event(update));
                        }
                        if let Some(turn) = active.as_mut() {
                            if update.get("sessionUpdate").and_then(Value::as_str)
                                == Some("session_info_update")
                            {
                                if let Some(new) = acp_title(update) {
                                    emit_protocol(&turn.sink, &conversation_id, vec![title_event(&new)]);
                                    title = Some(new);
                                }
                                continue;
                            }
                            let events = turn.translator.on_acp_update(update);
                            emit_protocol(&turn.sink, &conversation_id, events);
                        }
                        continue;
                    }
                    if value.get("method").and_then(Value::as_str)
                        == Some("session/request_permission")
                    {
                        let request_id = value.get("id").cloned().unwrap_or(Value::Null);
                        let params = value.get("params").cloned().unwrap_or(Value::Null);
                        if opts.bypass_approvals && !opts.ask_before_changes {
                            let result = acp_permission_response(&params, true);
                            let _ = acp_write(
                                &mut stdin,
                                &json!({ "jsonrpc": "2.0", "id": request_id, "result": result }),
                            ).await;
                        } else if let Some(turn) = active.as_ref() {
                            permission_params.insert(request_id.to_string(), params.clone());
                            // `{}` rather than null: the card renders the tool
                            // call straight from `input`.
                            let tool_call = params
                                .get("toolCall")
                                .filter(|value| value.is_object())
                                .cloned()
                                .unwrap_or_else(|| json!({}));
                            emit_protocol(
                                &turn.sink,
                                &conversation_id,
                                vec![json!({
                                    "type": "cli_control_request",
                                    "requestId": request_id,
                                    "source": "acp",
                                    "toolName": tool_call.get("title").and_then(Value::as_str).unwrap_or("tool"),
                                    "input": tool_call,
                                    "toolUseId": tool_call.get("toolCallId"),
                                    "suggestions": params.get("options"),
                                })],
                            );
                        } else {
                            // No turn owns this request, so nothing can ever
                            // answer it — cancel instead of blocking the agent.
                            acp_decline_request(&mut stdin, &value).await;
                        }
                        continue;
                    }
                    if value.get("method").is_some() {
                        // We advertise no filesystem or terminal capabilities.
                        if value.get("id").is_some() { acp_decline_request(&mut stdin, &value).await; }
                        continue;
                    }
                    if let Some((_, sink)) = title_request.take_if(|(id, _)| {
                        value.get("id").and_then(Value::as_u64) == Some(*id)
                    }) {
                        let listed = value
                            .pointer("/result/sessions")
                            .and_then(Value::as_array)
                            .into_iter()
                            .flatten()
                            .find(|s| s.get("sessionId").and_then(Value::as_str) == Some(&session_id));
                        if let Some(new) = listed.and_then(acp_title) {
                            emit_protocol(&sink, &conversation_id, vec![title_event(&new)]);
                            title = Some(new);
                        }
                        continue;
                    }
                    let Some(turn) = active.as_mut() else { continue };
                    let Some(id) = value.get("id").and_then(Value::as_u64) else { continue };
                    if !turn.prompt_ids.remove(&id) { continue; }
                    let error = value.get("error").map(Value::to_string).or_else(|| acp_stop_reason_error(&value));
                    turn.prompt_error = turn.prompt_error.take().or(error);
                    let sink = {
                        // Keep admission locked until agent_end marks the host turn
                        // closing, so a racing steer can be dispatched after settlement.
                        let mut pending = opencode_pending_prompts.as_ref().map(|count| count.lock().unwrap());
                        if let Some(count) = pending.as_mut() {
                            **count -= 1;
                            if **count > 0 { continue; }
                        }
                        let mut turn = active.take().expect("active turn exists");
                        permission_params.clear();
                        let error = turn.prompt_error.take();
                        emit_protocol(
                            &turn.sink,
                            &conversation_id,
                            turn.translator.finish(error.as_deref()),
                        );
                        let streamed = turn.translator.opened;
                        let sink = turn.sink.clone();
                        let _ = turn.outcome.send(CliTurnOutcome {
                            resume_id: Some(session_id.clone()),
                            messages: turn.translator.take_messages(),
                            aborted: false,
                            streamed,
                            resume_rejected: false,
                            error,
                        });
                        sink
                    };
                    if title.is_none() && can_list {
                        let id = next_id;
                        next_id += 1;
                        let _ = acp_write(
                            &mut stdin,
                            &json!({
                                "jsonrpc": "2.0",
                                "id": id,
                                "method": "session/list",
                                "params": { "cwd": cwd_string }
                            }),
                        ).await;
                        title_request = Some((id, sink));
                    }
                }
            }
        }
        if let Some(mut turn) = active {
            emit_protocol(
                &turn.sink,
                &conversation_id,
                turn.translator
                    .finish(Some("ACP process exited unexpectedly")),
            );
            let streamed = turn.translator.opened;
            let _ = turn.outcome.send(CliTurnOutcome {
                resume_id: Some(session_id),
                messages: turn.translator.take_messages(),
                aborted: false,
                streamed,
                resume_rejected: false,
                error: Some("ACP process exited unexpectedly".to_string()),
            });
        }
        let _ = child.wait().await;
    });

    Ok(handle)
}
