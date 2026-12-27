//! Background scheduler that fires due automations.
//!
//! Runs as a single long-lived task on the host async runtime. Every tick it
//! asks the store for automations whose `next_run_at` has arrived, fires each
//! one (mint a conversation, spawn pi, send the prompt), records the outcome,
//! and advances the schedule.
//!
//! It deliberately takes a `SchedulerCtx` — a cheap clone of the slice of
//! `AppState` it needs — rather than borrowing the host-managed `AppState`.
//! That keeps the task `'static + Send` and lets it own its dependencies across
//! `.await` points (the pi pool is the same `Arc<Mutex<…>>` AppState holds, so
//! a conversation fired here is reused when the user later opens its card).

use crate::app_event::AppEvent;
use crate::automation::Automation;
use crate::monitor::Monitor;
use crate::pi_rpc::PiRpc;
use crate::secrets;
use crate::store::{now_ms, Conversation, Store};
use host::{AppHandle, Emitter};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::Mutex;
use uuid::Uuid;

/// How often the scheduler checks for due automations. Minute-granularity
/// schedules tolerate a sub-minute slip, so a 20s cadence is plenty.
const TICK: Duration = Duration::from_secs(20);

type PiPool = Arc<Mutex<HashMap<String, Arc<PiRpc>>>>;
/// Set of automation ids with a fire currently in flight. A plain std mutex
/// (held only for set ops, never across an await) so the RAII guard can release
/// it from `Drop`, including on panic.
pub type InFlight = Arc<std::sync::Mutex<HashSet<String>>>;

/// The slice of `AppState` the scheduler needs. Cloneable (everything is an
/// `Arc`, `PathBuf`, or `AppHandle`) so it can run as a standalone task.
#[derive(Clone)]
pub struct SchedulerCtx {
    pub store: Arc<Store>,
    pub pool: PiPool,
    /// Dedup guard shared with `AppState` so a manual run-now and the scheduler
    /// tick (or overlapping ticks during a slow fire) can't double-fire one id.
    pub inflight: InFlight,
    pub handle: AppHandle,
    pub pi_bin: PathBuf,
    pub sessions_dir: PathBuf,
    pub default_workspace: PathBuf,
}

/// RAII claim on an automation id. Dropping it — normally or on panic —
/// releases the claim so the automation can fire again.
struct InFlightGuard {
    set: InFlight,
    id: String,
}

impl Drop for InFlightGuard {
    fn drop(&mut self) {
        self.set
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&self.id);
    }
}

/// Claim `id` if no fire is already in flight for it. `None` means "skip —
/// already running".
fn claim(set: &InFlight, id: &str) -> Option<InFlightGuard> {
    let mut g = set.lock().unwrap_or_else(|e| e.into_inner());
    if g.contains(id) {
        return None;
    }
    g.insert(id.to_string());
    Some(InFlightGuard {
        set: set.clone(),
        id: id.to_string(),
    })
}

/// Entry point: self-heal next-run times once, then tick forever.
pub async fn run_scheduler(ctx: SchedulerCtx) {
    ensure_next_runs(&ctx);
    loop {
        tokio::time::sleep(TICK).await;
        tick(&ctx).await;
    }
}

/// On startup, compute `next_run_at` for any enabled automation missing one.
/// Rows with a (possibly past-due) slot are left untouched so the next tick
/// fires them exactly once as catch-up rather than replaying a backlog.
fn ensure_next_runs(ctx: &SchedulerCtx) {
    let autos = match ctx.store.list_automations() {
        Ok(a) => a,
        Err(e) => {
            tracing::warn!("scheduler: list_automations failed: {e}");
            return;
        }
    };
    let now = now_ms();
    for a in autos {
        if !a.enabled || a.next_run_at.is_some() {
            continue;
        }
        let next = a.schedule.initial_next_run(now);
        if let Err(e) = ctx.store.set_automation_next_run(&a.id, next, now) {
            tracing::warn!("scheduler: set_next_run for {} failed: {e}", a.id);
            continue;
        }
        if let Ok(Some(updated)) = ctx.store.get_automation(&a.id) {
            emit(
                ctx,
                AppEvent::AutomationUpdated {
                    automation: Box::new(updated),
                },
            );
        }
    }
}

async fn tick(ctx: &SchedulerCtx) {
    let now = now_ms();
    let due = match ctx.store.list_due_automations(now) {
        Ok(d) => d,
        Err(e) => {
            tracing::warn!("scheduler: list_due failed: {e}");
            return;
        }
    };
    for auto in due {
        // Skip if a fire is already in flight (a previous tick is still running
        // it, or a manual run-now claimed it) — the row stays due until
        // mark_automation_ran advances next_run.
        let Some(guard) = claim(&ctx.inflight, &auto.id) else {
            continue;
        };
        // Each automation fires on its own task so one slow or wedged pi can't
        // stall the others or the tick loop; a panic is contained to the task.
        let ctx = ctx.clone();
        host::async_runtime::spawn(async move {
            let _ = run_and_record(&ctx, &auto, false, guard).await;
        });
    }
}

/// Fire `auto`, persist the outcome, and emit the matching event. Returns the
/// minted conversation on success so the run-now command can hand it straight
/// back to the caller (which navigates into it immediately).
///
/// When `manual` (run-now), the schedule is NOT advanced — a manual trigger
/// shouldn't shift the recurring slot or disable a one-shot.
async fn run_and_record(
    ctx: &SchedulerCtx,
    auto: &Automation,
    manual: bool,
    guard: InFlightGuard,
) -> Result<Conversation, String> {
    // At-most-once: advance the schedule BEFORE firing. The in-flight `claim`
    // guard is in-memory and dies with the process, so if we crash mid-fire the
    // row must already point at its next slot — otherwise it's still due and
    // re-fires on every restart. Computing `next_after(now)` (rather than
    // replaying a backlog of slots missed while asleep) also collapses a long
    // suspend into a single catch-up fire. A manual run-now never shifts the
    // schedule, so it skips this.
    if !manual {
        let now = now_ms();
        let (next_run, enabled) = if auto.schedule.is_recurring() {
            (auto.schedule.next_after(now), true)
        } else {
            // One-shot: spent → disable and clear the slot up front.
            (None, false)
        };
        if let Err(e) = ctx
            .store
            .set_automation_enabled(&auto.id, enabled, next_run, now)
        {
            tracing::warn!(
                "scheduler: pre-fire schedule advance for {} failed: {e}",
                auto.id
            );
        }
    }

    // An Owner's schedule: the owner builds the run (prompt from its home,
    // limits, inbox hand-off) and fires it; we only record the outcome here.
    if let Some(owner_id) = auto.owner_id.clone() {
        if let (Some(monitor), false) = (&auto.monitor, manual) {
            // Holds the claim, so a slow check never overlaps itself.
            return check_monitor(ctx, auto, &owner_id, monitor.clone(), guard).await;
        }
        drop(guard);
        return fire_owner_schedule(ctx, auto, &owner_id, manual, auto.prompt.clone()).await;
    }

    // CLI backends (claude-code / codex) fire through the shared CLI-turn
    // dispatcher instead of a pi: mint a plain row (no process, no session
    // file), then dispatch the prompt — history persistence, worktree
    // isolation, and streaming all ride the same path chat turns use.
    if cetus_bridge::cli_agent::CliBackend::from_id(&auto.backend).is_some() {
        return fire_cli(ctx, auto, guard).await;
    }

    let created = spawn_pi_conversation(ctx, &RunSpec::from_automation(auto)).await;
    let ran_at = now_ms();
    match created {
        Ok((conv, pi)) => {
            let _ =
                ctx.store
                    .record_automation_outcome(&auto.id, ran_at, Some(&conv.id), "ok", None);
            if let Ok(Some(updated)) = ctx.store.get_automation(&auto.id) {
                emit(
                    ctx,
                    AppEvent::AutomationFired {
                        automation: Box::new(updated),
                        conversation: conv.clone(),
                    },
                );
            }
            // Dispatch the prompt off the critical path. The row and its pi
            // already exist, so run-now returns *now* and the UI jumps straight
            // in — the perceived latency matches opening a fresh chat instead of
            // also waiting on `apply_choice` + `send_prompt`. The in-flight
            // `guard` rides into the task so the claim isn't released until the
            // prompt is actually sent; a dispatch failure downgrades the recorded
            // outcome to "error" and refreshes the card.
            let ctx = ctx.clone();
            let auto_id = auto.id.clone();
            let conv_id = conv.id.clone();
            let model = conv.model.clone();
            let prompt = auto.prompt.clone();
            host::async_runtime::spawn(async move {
                let _guard = guard;
                let sent = async {
                    crate::model_bridge::apply_choice(&pi, &ctx.store, &model)
                        .await
                        .map_err(|e| e.to_string())?;
                    pi.send_prompt(&prompt, Vec::new())
                        .await
                        .map_err(|e| e.to_string())?;
                    Ok::<(), String>(())
                }
                .await;
                match sent {
                    Ok(()) => {
                        ctx.store.touch(&conv_id, now_ms()).ok();
                    }
                    Err(e) => {
                        tracing::warn!("automation {auto_id} prompt dispatch failed: {e}");
                        let _ = ctx.store.record_automation_outcome(
                            &auto_id,
                            now_ms(),
                            Some(&conv_id),
                            "error",
                            Some(&e),
                        );
                        if let Ok(Some(updated)) = ctx.store.get_automation(&auto_id) {
                            emit(
                                &ctx,
                                AppEvent::AutomationUpdated {
                                    automation: Box::new(updated),
                                },
                            );
                        }
                    }
                }
            });
            Ok(conv)
        }
        Err(e) => {
            tracing::warn!("automation {} failed to fire: {e}", auto.id);
            let _ = ctx
                .store
                .record_automation_outcome(&auto.id, ran_at, None, "error", Some(&e));
            if let Ok(Some(updated)) = ctx.store.get_automation(&auto.id) {
                emit(
                    ctx,
                    AppEvent::AutomationUpdated {
                        automation: Box::new(updated),
                    },
                );
            }
            // `guard` drops here → claim released.
            Err(e)
        }
    }
}

/// Fire an automation on a CLI backend: insert the conversation row (backend +
/// model override carried from the automation; empty session_file — the first
/// turn mints the resume token) and dispatch the prompt via
/// [`crate::cli_backend::dispatch_turn`]. The dispatch is fire-and-stream, so
/// the recorded "ok" means "launched", same as the pi path's contract.
async fn fire_cli(
    ctx: &SchedulerCtx,
    auto: &Automation,
    guard: InFlightGuard,
) -> Result<Conversation, String> {
    let conv = match cli_conversation_row(ctx, &RunSpec::from_automation(auto)) {
        Ok(c) => c,
        Err(e) => {
            let _ =
                ctx.store
                    .record_automation_outcome(&auto.id, now_ms(), None, "error", Some(&e));
            return Err(e);
        }
    };
    let dispatched = (|| -> Result<(), String> {
        ctx.store.insert(&conv).map_err(|e| e.to_string())?;
        crate::cli_backend::dispatch_turn(&ctx.handle, &conv, &auto.prompt, Vec::new())
    })();
    let ran_at = now_ms();
    match dispatched {
        Ok(()) => {
            let _ =
                ctx.store
                    .record_automation_outcome(&auto.id, ran_at, Some(&conv.id), "ok", None);
            if let Ok(Some(updated)) = ctx.store.get_automation(&auto.id) {
                emit(
                    ctx,
                    AppEvent::AutomationFired {
                        automation: Box::new(updated),
                        conversation: conv.clone(),
                    },
                );
            }
            drop(guard); // dispatch is running detached; release the claim
            Ok(conv)
        }
        Err(e) => {
            tracing::warn!("automation {} (cli) failed to fire: {e}", auto.id);
            let _ = ctx
                .store
                .record_automation_outcome(&auto.id, ran_at, None, "error", Some(&e));
            if let Ok(Some(updated)) = ctx.store.get_automation(&auto.id) {
                emit(
                    ctx,
                    AppEvent::AutomationUpdated {
                        automation: Box::new(updated),
                    },
                );
            }
            Err(e)
        }
    }
}

/// Run-now entry for the command layer. Fires immediately without shifting the
/// schedule and returns the minted conversation so the UI can jump straight
/// into it.
pub async fn run_now(ctx: &SchedulerCtx, id: &str) -> Result<Conversation, String> {
    let auto = ctx
        .store
        .get_automation(id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "automation not found".to_string())?;
    let Some(guard) = claim(&ctx.inflight, id) else {
        return Err("this automation is already running".to_string());
    };
    run_and_record(ctx, &auto, true, guard).await
}

/// What a fired run needs to mint its conversation. Built from an automation
/// or, for owner runs, from the owner's config.
pub struct RunSpec {
    pub title: String,
    /// Empty → the default chat workspace.
    pub workspace_dir: String,
    pub model: crate::model::ModelChoice,
    pub backend: String,
    pub cli_model: String,
    pub cli_effort: String,
    pub source_automation_id: Option<String>,
    /// Preset id for the minted conversation. Owner runs pick it up front so
    /// their `owner_runs` row exists before the conversation becomes visible —
    /// otherwise a list read in between shows the run in the main chat list.
    pub conversation_id: Option<String>,
    /// Owner whose run this is; stamped on the returned row.
    pub owner_id: Option<String>,
}

impl RunSpec {
    fn from_automation(auto: &Automation) -> Self {
        Self {
            title: run_title(&auto.name),
            workspace_dir: auto.workspace_dir.clone(),
            model: auto.model.clone(),
            backend: auto.backend.clone(),
            cli_model: auto.cli_model.clone(),
            cli_effort: auto.cli_effort.clone(),
            source_automation_id: Some(auto.id.clone()),
            conversation_id: None,
            owner_id: None,
        }
    }

    fn conversation_id(&self) -> String {
        self.conversation_id
            .clone()
            .unwrap_or_else(|| Uuid::new_v4().to_string())
    }

    fn is_cli(&self) -> bool {
        cetus_bridge::cli_agent::CliBackend::from_id(&self.backend).is_some()
    }
}

fn resolve_workspace(ctx: &SchedulerCtx, dir: &str) -> Result<PathBuf, String> {
    if dir.trim().is_empty() {
        std::fs::create_dir_all(&ctx.default_workspace).map_err(|e| e.to_string())?;
        Ok(ctx.default_workspace.clone())
    } else {
        crate::folders::ensure_workspace(&ctx.handle, dir)
    }
}

/// The row for a CLI-backend run (no process, empty session_file — the first
/// turn mints the resume token). Not yet inserted.
fn cli_conversation_row(ctx: &SchedulerCtx, spec: &RunSpec) -> Result<Conversation, String> {
    let workspace = resolve_workspace(ctx, &spec.workspace_dir)?;
    let now = now_ms();
    Ok(Conversation {
        id: spec.conversation_id(),
        title: spec.title.clone(),
        session_file: String::new(),
        workspace_dir: workspace.to_string_lossy().to_string(),
        model: spec.model.clone(),
        created_at: now,
        updated_at: now,
        archived_at: None,
        unread_at: None,
        source_automation_id: spec.source_automation_id.clone(),
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".to_string(),
        backend: spec.backend.clone(),
        cli_model: spec.cli_model.clone(),
        cli_effort: spec.cli_effort.clone(),
        run_state: "idle".to_string(),
        pinned_at: None,
        owner_id: spec.owner_id.clone(),
    })
}

/// Mint a conversation: spawn its pi, open a session, register the pi in the
/// shared pool, and insert the row. Returns the row and its pi so the caller can
/// dispatch the prompt separately (off the critical path). Mirrors
/// `commands::new_conversation`, minus auto-titling — the run is titled after the
/// automation so its board card is recognizable.
async fn spawn_pi_conversation(
    ctx: &SchedulerCtx,
    spec: &RunSpec,
) -> Result<(Conversation, Arc<PiRpc>), String> {
    let workspace = resolve_workspace(ctx, &spec.workspace_dir)?;

    let id = spec.conversation_id();
    let mut env = secrets::load_env();
    if cetus_bridge::remote::parse_remote_workspace(&workspace.to_string_lossy()).is_none() {
        use host::Manager as _;
        let state = ctx.handle.state::<crate::AppState>();
        env.extend(crate::control::agent_env(&state.app_data_dir, &id));
    }
    let runtime_config = crate::prompts::cetus_runtime_config(None);
    let event_sink = Arc::new(crate::host_bridge::HostEventSink::new(ctx.handle.clone()));
    let task_spawner = Arc::new(crate::host_bridge::HostTaskSpawner);
    let pi = Arc::new(
        PiRpc::spawn(
            event_sink,
            task_spawner,
            &ctx.pi_bin,
            &ctx.sessions_dir,
            &workspace,
            env,
            Some(id.clone()),
            runtime_config,
        )
        .map_err(|e| e.to_string())?,
    );
    let session_file = pi.new_session().await.map_err(|e| e.to_string())?;
    let now = now_ms();
    let conv = Conversation {
        id: id.clone(),
        title: spec.title.clone(),
        session_file,
        workspace_dir: workspace.to_string_lossy().to_string(),
        model: spec.model.clone(),
        created_at: now,
        updated_at: now,
        archived_at: None,
        unread_at: None,
        source_automation_id: spec.source_automation_id.clone(),
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".to_string(),
        backend: crate::store::default_backend(),
        cli_model: String::new(),
        cli_effort: String::new(),
        run_state: "idle".to_string(),
        pinned_at: None,
        owner_id: spec.owner_id.clone(),
    };
    // Register the pi in the shared pool BEFORE the row becomes visible, so a
    // concurrent pi_for() reuses this process rather than spawning a second one
    // on the same session file. (switch_conversation reads the row first, so an
    // open can only resolve once this pool entry is already in place.)
    ctx.pool.lock().await.insert(id.clone(), pi.clone());
    if let Err(e) = ctx.store.insert(&conv) {
        ctx.pool.lock().await.remove(&id); // undo registration; pi drops → child killed
        return Err(e.to_string());
    }
    Ok((conv, pi))
}

/// Launch a run with no automation bookkeeping: mint the conversation on the
/// spec's runtime and start sending `prompt`. Returns once the row exists; the
/// prompt streams in the background. Used by owner runs.
pub async fn launch(
    ctx: &SchedulerCtx,
    spec: &RunSpec,
    prompt: &str,
) -> Result<Conversation, String> {
    if spec.is_cli() {
        let conv = cli_conversation_row(ctx, spec)?;
        ctx.store.insert(&conv).map_err(|e| e.to_string())?;
        crate::cli_backend::dispatch_turn(&ctx.handle, &conv, prompt, Vec::new())?;
        return Ok(conv);
    }
    let (conv, pi) = spawn_pi_conversation(ctx, spec).await?;
    let store = ctx.store.clone();
    let conv_id = conv.id.clone();
    let model = conv.model.clone();
    let prompt = prompt.to_string();
    host::async_runtime::spawn(async move {
        let sent = async {
            crate::model_bridge::apply_choice(&pi, &store, &model)
                .await
                .map_err(|e| e.to_string())?;
            pi.send_prompt(&prompt, Vec::new())
                .await
                .map_err(|e| e.to_string())?;
            Ok::<(), String>(())
        }
        .await;
        match sent {
            Ok(()) => {
                store.touch(&conv_id, now_ms()).ok();
            }
            Err(e) => tracing::warn!("run {conv_id} prompt dispatch failed: {e}"),
        }
    });
    Ok(conv)
}

/// Run a monitor's check, and start a run if it found something new. A run
/// that couldn't start (daily cap, too soon) is asked for again next check.
async fn check_monitor(
    ctx: &SchedulerCtx,
    auto: &Automation,
    owner_id: &str,
    mut monitor: Monitor,
    guard: InFlightGuard,
) -> Result<Conversation, String> {
    let owner = ctx.store.get_owner(owner_id).map_err(|e| e.to_string())?;
    let Some(owner) = owner.filter(|o| o.status == "active") else {
        return Err("the project is not active".into());
    };
    let result = crate::monitor::check(&monitor.command, Path::new(&owner.home_dir)).await;
    let news = monitor.observe(result, now_ms());
    let fired = match &news {
        Some(news) => {
            let note = crate::monitor::wake_note(&auto.name, &auto.prompt, news);
            let fired = fire_owner_schedule(ctx, auto, owner_id, false, note).await;
            if fired.is_ok() {
                monitor.woke(news, now_ms());
            }
            fired
        }
        None => Err("nothing new".into()),
    };
    if let Err(e) = ctx.store.save_monitor(&auto.id, &monitor) {
        tracing::warn!("scheduler: saving monitor {} failed: {e}", auto.id);
    }
    drop(guard);
    if let Ok(Some(updated)) = ctx.store.get_automation(&auto.id) {
        emit(
            ctx,
            AppEvent::AutomationUpdated {
                automation: Box::new(updated),
            },
        );
    }
    fired
}

/// Fire one of an owner's schedules and record the outcome on the automation.
/// A one-shot follow-up that collides with another run is pushed back rather
/// than dropped.
async fn fire_owner_schedule(
    ctx: &SchedulerCtx,
    auto: &Automation,
    owner_id: &str,
    manual: bool,
    note: String,
) -> Result<Conversation, String> {
    let kind = if auto.run_kind.is_empty() {
        "work"
    } else {
        auto.run_kind.as_str()
    };
    let workspace = (!auto.workspace_dir.trim().is_empty()).then(|| auto.workspace_dir.clone());
    let fired = crate::owner_api::start_run(
        ctx,
        owner_id,
        crate::owner_api::RunRequest {
            kind: kind.to_string(),
            note,
            message: String::new(),
            automation_id: Some(auto.id.clone()),
            workspace_dir: workspace,
            enforce_limits: !manual,
        },
    )
    .await;
    let ran_at = now_ms();
    let result = match fired {
        Ok(crate::owner_api::Fired::Started(conv)) => {
            let _ =
                ctx.store
                    .record_automation_outcome(&auto.id, ran_at, Some(&conv.id), "ok", None);
            Ok(*conv)
        }
        Ok(crate::owner_api::Fired::Skipped { reason, retry_at }) => {
            if let (false, Some(at)) = (auto.schedule.is_recurring(), retry_at) {
                let _ = ctx
                    .store
                    .set_automation_enabled(&auto.id, true, Some(at), ran_at);
            }
            let _ = ctx.store.record_automation_outcome(
                &auto.id,
                ran_at,
                None,
                "skipped",
                Some(&reason),
            );
            Err(reason)
        }
        Err(e) => {
            tracing::warn!("owner schedule {} failed to fire: {e}", auto.id);
            let _ = ctx
                .store
                .record_automation_outcome(&auto.id, ran_at, None, "error", Some(&e));
            Err(e)
        }
    };
    if let Ok(Some(updated)) = ctx.store.get_automation(&auto.id) {
        emit(
            ctx,
            AppEvent::AutomationUpdated {
                automation: Box::new(updated),
            },
        );
    }
    result
}

fn run_title(name: &str) -> String {
    let n = name.trim();
    if n.is_empty() {
        "Automation".to_string()
    } else {
        n.chars().take(80).collect()
    }
}

fn emit(ctx: &SchedulerCtx, event: AppEvent) {
    let _ = ctx.handle.emit("app-event", event);
}
