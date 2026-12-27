//! Owner operations shared by the frontend commands, the control socket
//! (`cetus rsi …`), and the scheduler. Every mutation emits an app event so
//! the Owners page stays live no matter who made the change.

use crate::app_event::AppEvent;
use crate::automation::{Automation, AutomationInput};
use crate::owner::{
    self, MetricPoint, Owner, OwnerInboxItem, OwnerInput, OwnerPatch, OwnerReport, OwnerRun,
    OwnerScheduleInput, OwnerView, OwnerWorkspace,
};
use crate::scheduler::{RunSpec, SchedulerCtx};
use crate::store::{now_ms, Conversation, Store};
use crate::AppState;
use host::{AppHandle, Emitter, Manager};
use serde_json::Value;
use std::path::{Path, PathBuf};
use uuid::Uuid;

fn emit(handle: &AppHandle, event: AppEvent) {
    let _ = handle.emit("app-event", event);
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// ---- reads ------------------------------------------------------------------

fn start_of_today_ms() -> i64 {
    use chrono::{Local, TimeZone as _};
    let today = Local::now().date_naive().and_hms_opt(0, 0, 0);
    today
        .and_then(|n| match Local.from_local_datetime(&n) {
            chrono::LocalResult::Single(d) | chrono::LocalResult::Ambiguous(d, _) => {
                Some(d.timestamp_millis())
            }
            chrono::LocalResult::None => None,
        })
        .unwrap_or_else(|| now_ms() - 86_400_000)
}

pub fn view(store: &Store, o: Owner) -> OwnerView {
    let workspaces = store.list_owner_workspaces(&o.id).unwrap_or_default();
    let open_inbox = store.count_open_owner_inbox(&o.id).unwrap_or(0);
    let next_run_at = store
        .list_owner_automations(&o.id)
        .unwrap_or_default()
        .into_iter()
        // A monitor's next check is not a run.
        .filter(|a| a.enabled && a.monitor.is_none())
        .filter_map(|a| a.next_run_at)
        .min();
    let runs_today = store
        .count_owner_runs_since(&o.id, start_of_today_ms())
        .unwrap_or(0);
    let stalled = o.stall_count >= owner::STALL_THRESHOLD;
    OwnerView {
        owner: o,
        workspaces,
        open_inbox,
        next_run_at,
        runs_today,
        stalled,
    }
}

fn load(store: &Store, id: &str) -> Result<Owner, String> {
    store
        .get_owner(id)
        .map_err(err)?
        .ok_or_else(|| format!("RSI project not found: {id}"))
}

pub fn list(store: &Store) -> Result<Vec<OwnerView>, String> {
    Ok(store
        .list_owners()
        .map_err(err)?
        .into_iter()
        .map(|o| view(store, o))
        .collect())
}

pub fn get(store: &Store, id: &str) -> Result<OwnerView, String> {
    Ok(view(store, load(store, id)?))
}

/// Re-read an owner and broadcast it.
pub fn emit_owner(handle: &AppHandle, id: &str) {
    let state = handle.state::<AppState>();
    if let Ok(v) = get(&state.store, id) {
        emit(handle, AppEvent::OwnerUpdated { owner: Box::new(v) });
    }
}

pub fn runs(store: &Store, id: &str, limit: i64) -> Result<Vec<OwnerRun>, String> {
    load(store, id)?;
    store.list_owner_runs(id, limit).map_err(err)
}

pub fn metrics(store: &Store, id: &str) -> Result<Vec<MetricPoint>, String> {
    let o = load(store, id)?;
    Ok(owner::read_metrics(Path::new(&o.home_dir)))
}

pub fn schedules(store: &Store, id: &str) -> Result<Vec<Automation>, String> {
    load(store, id)?;
    store.list_owner_automations(id).map_err(err)
}

pub fn inbox(store: &Store, owner_id: Option<&str>) -> Result<Vec<OwnerInboxItem>, String> {
    if let Some(id) = owner_id {
        load(store, id)?;
    }
    store.list_owner_inbox(owner_id, 100).map_err(err)
}

/// Memory files the UI may open. Restricted to the known set so this can't
/// be used to read arbitrary paths.
fn memory_path(o: &Owner, name: &str) -> Result<PathBuf, String> {
    if owner::MEMORY_FILES.contains(&name) {
        Ok(Path::new(&o.home_dir).join(name))
    } else {
        Err(format!("not a project memory file: {name}"))
    }
}

pub fn read_file(store: &Store, id: &str, name: &str) -> Result<String, String> {
    let o = load(store, id)?;
    let path = memory_path(&o, name)?;
    match std::fs::read_to_string(&path) {
        Ok(s) => Ok(s),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(err(e)),
    }
}

pub fn write_file(store: &Store, id: &str, name: &str, text: &str) -> Result<(), String> {
    let o = load(store, id)?;
    let path = memory_path(&o, name)?;
    std::fs::write(path, text).map_err(err)
}

// ---- caller resolution -----------------------------------------------------

/// Which owner a `cetus rsi …` call acts on. Inside an owner run the calling
/// conversation decides, and naming a different owner is refused, so an owner
/// can only touch its own schedules and inbox. Outside a run the caller must
/// name one.
pub fn resolve_caller(
    store: &Store,
    conversation_id: &str,
    explicit: Option<&str>,
) -> Result<String, String> {
    let from_run = if conversation_id.is_empty() {
        None
    } else {
        store
            .get_owner_run(conversation_id)
            .map_err(err)?
            .map(|r| r.owner_id)
    };
    match (from_run, explicit.filter(|e| !e.is_empty())) {
        (Some(mine), Some(named)) if mine != named => Err(format!(
            "this run belongs to project {mine}; it can't act on project {named}"
        )),
        (Some(mine), _) => Ok(mine),
        (None, Some(named)) => {
            load(store, named)?;
            Ok(named.to_string())
        }
        (None, None) => Err(
            "no project: run this inside a project's run, or pass its id (`cetus rsi list`)"
                .to_string(),
        ),
    }
}

// ---- create / edit / delete ----------------------------------------------

fn expand_home(p: &str) -> PathBuf {
    let p = p.trim();
    if let Some(rest) = p.strip_prefix("~/") {
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(p)
}

fn normalize_dir(p: &str) -> String {
    let s = expand_home(p).to_string_lossy().to_string();
    if s.len() > 1 {
        s.trim_end_matches('/').to_string()
    } else {
        s
    }
}

fn check_workspace(w: &OwnerWorkspace) -> Result<OwnerWorkspace, String> {
    let dir = normalize_dir(&w.dir);
    if dir.is_empty() || !Path::new(&dir).is_absolute() {
        return Err(format!("workspace must be an absolute path: {:?}", w.dir));
    }
    if !Path::new(&dir).is_dir() {
        return Err(format!("not a directory: {dir}"));
    }
    Ok(OwnerWorkspace {
        dir,
        role: w.role.trim().to_string(),
    })
}

pub async fn create(
    handle: &AppHandle,
    input: OwnerInput,
) -> Result<(OwnerView, Option<Conversation>), String> {
    let name = input.name.trim().to_string();
    if name.is_empty() {
        return Err("name is required".into());
    }
    if input.goal.trim().is_empty() {
        return Err("goal is required".into());
    }
    owner::validate_autonomy(&input.autonomy)?;
    let workspaces = input
        .workspaces
        .iter()
        .map(check_workspace)
        .collect::<Result<Vec<_>, _>>()?;
    let home = match input.home_dir.as_deref().filter(|h| !h.trim().is_empty()) {
        Some(h) => expand_home(h),
        None => owner::unique_home(&owner::owners_root(), &owner::slugify(&name)),
    };
    owner::scaffold_home(&home, &name, input.goal.trim())
        .map_err(|e| format!("could not set up {}: {e}", home.display()))?;

    let state = handle.state::<AppState>();
    let now = now_ms();
    let o = Owner {
        id: format!("own_{}", &Uuid::new_v4().simple().to_string()[..12]),
        name,
        goal: input.goal.trim().to_string(),
        home_dir: normalize_dir(&home.to_string_lossy()),
        status: if input.skip_onboarding {
            "active".into()
        } else {
            "onboarding".into()
        },
        autonomy: input.autonomy,
        max_runs_per_day: input.max_runs_per_day.clamp(1, 48),
        model: input.model,
        backend: input.backend,
        cli_model: input.cli_model,
        cli_effort: input.cli_effort,
        created_at: now,
        updated_at: now,
        activated_at: input.skip_onboarding.then_some(now),
        last_run_at: None,
        last_conversation_id: None,
        run_count: 0,
        stall_count: 0,
        last_report: None,
    };
    state.store.insert_owner(&o).map_err(err)?;
    for w in &workspaces {
        state
            .store
            .upsert_owner_workspace(&o.id, w, now)
            .map_err(err)?;
    }
    emit_owner(handle, &o.id);

    let conv = if input.skip_onboarding {
        None
    } else {
        let ctx = state.scheduler_ctx();
        match start_run(&ctx, &o.id, RunRequest::adhoc("onboard", "")).await? {
            Fired::Started(c) => Some(*c),
            Fired::Skipped { reason, .. } => return Err(reason),
        }
    };
    Ok((get(&state.store, &o.id)?, conv))
}

pub fn update(handle: &AppHandle, id: &str, patch: OwnerPatch) -> Result<OwnerView, String> {
    let state = handle.state::<AppState>();
    let mut o = load(&state.store, id)?;
    if let Some(n) = patch.name {
        let n = n.trim().to_string();
        if n.is_empty() {
            return Err("name can't be empty".into());
        }
        o.name = n;
    }
    if let Some(g) = patch.goal {
        o.goal = g.trim().to_string();
    }
    if let Some(a) = patch.autonomy {
        owner::validate_autonomy(&a)?;
        o.autonomy = a;
    }
    if let Some(m) = patch.max_runs_per_day {
        o.max_runs_per_day = m.clamp(1, 48);
    }
    if let Some(m) = patch.model {
        o.model = m;
    }
    if let Some(b) = patch.backend {
        o.backend = b;
    }
    if let Some(m) = patch.cli_model {
        o.cli_model = m;
    }
    if let Some(e) = patch.cli_effort {
        o.cli_effort = e;
    }
    o.updated_at = now_ms();
    state.store.update_owner_config(&o).map_err(err)?;
    emit_owner(handle, id);
    get(&state.store, id)
}

/// Pause stops scheduled runs (they're skipped, not disabled, so resuming
/// needs no schedule surgery). Resume returns to onboarding if the charter
/// was never approved.
pub fn set_paused(handle: &AppHandle, id: &str, paused: bool) -> Result<OwnerView, String> {
    let state = handle.state::<AppState>();
    let o = load(&state.store, id)?;
    let status = if paused {
        "paused"
    } else if o.activated_at.is_some() {
        "active"
    } else {
        "onboarding"
    };
    state
        .store
        .set_owner_status(id, status, None, now_ms())
        .map_err(err)?;
    emit_owner(handle, id);
    get(&state.store, id)
}

/// Delete the owner, its schedules, inbox, and run index. The home directory
/// is left on disk (it is the user's data); its path is returned.
pub fn delete(handle: &AppHandle, id: &str) -> Result<String, String> {
    let state = handle.state::<AppState>();
    let o = load(&state.store, id)?;
    for a in state.store.list_owner_automations(id).map_err(err)? {
        crate::automation_api::delete(handle, &a.id)?;
    }
    state.store.delete_owner(id).map_err(err)?;
    emit(handle, AppEvent::OwnerDeleted { id: id.to_string() });
    Ok(o.home_dir)
}

pub fn link(handle: &AppHandle, id: &str, w: OwnerWorkspace) -> Result<OwnerView, String> {
    let state = handle.state::<AppState>();
    load(&state.store, id)?;
    let w = check_workspace(&w)?;
    state
        .store
        .upsert_owner_workspace(id, &w, now_ms())
        .map_err(err)?;
    emit_owner(handle, id);
    get(&state.store, id)
}

pub fn unlink(handle: &AppHandle, id: &str, dir: &str) -> Result<OwnerView, String> {
    let state = handle.state::<AppState>();
    load(&state.store, id)?;
    let n = state
        .store
        .delete_owner_workspace(id, &normalize_dir(dir))
        .map_err(err)?;
    if n == 0 {
        return Err(format!("{dir} is not linked to this project"));
    }
    emit_owner(handle, id);
    get(&state.store, id)
}

// ---- runs ---------------------------------------------------------------------

pub enum Fired {
    Started(Box<Conversation>),
    /// Not run. `retry_at` is set when a one-shot should try again later
    /// (it collided with another run) rather than be dropped.
    Skipped {
        reason: String,
        retry_at: Option<i64>,
    },
}

pub struct RunRequest {
    pub kind: String,
    /// Schedule slot note (scheduled runs).
    pub note: String,
    /// Human message (Message owner / ad-hoc run).
    pub message: String,
    pub automation_id: Option<String>,
    /// Run in this dir (must be the home or a linked repo).
    pub workspace_dir: Option<String>,
    /// Scheduled fires respect pause, onboarding, the daily cap, and spacing.
    /// A run the human asked for doesn't.
    pub enforce_limits: bool,
}

impl RunRequest {
    pub fn adhoc(kind: &str, message: &str) -> Self {
        Self {
            kind: kind.to_string(),
            note: String::new(),
            message: message.to_string(),
            automation_id: None,
            workspace_dir: None,
            enforce_limits: false,
        }
    }
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "onboard" => "Onboarding",
        "review" => "Review",
        "followup" => "Follow-up",
        "monitor" => "Monitor",
        "message" => "Message",
        "inbox" => "Inbox",
        _ => "Work",
    }
}

/// Fire one owner run: check limits, build the prompt, mint the
/// conversation, index the run, and hand over resolved inbox items.
pub async fn start_run(
    ctx: &SchedulerCtx,
    owner_id: &str,
    req: RunRequest,
) -> Result<Fired, String> {
    owner::validate_run_kind(&req.kind)?;
    let store = &ctx.store;
    let o = load(store, owner_id)?;
    let now = now_ms();

    if req.enforce_limits {
        let skip = |reason: &str| {
            Ok(Fired::Skipped {
                reason: reason.to_string(),
                retry_at: None,
            })
        };
        if o.status == "paused" {
            return skip("the project is paused");
        }
        if o.status == "onboarding" {
            return skip("still setting up (charter not approved)");
        }
        let today = store
            .count_owner_runs_since(owner_id, start_of_today_ms())
            .map_err(err)?;
        if today >= o.max_runs_per_day {
            return skip("daily run cap reached");
        }
        if let Some(last) = o.last_run_at {
            if now - last < owner::MIN_RUN_GAP_MS {
                return Ok(Fired::Skipped {
                    reason: "another run of this project started less than 20 minutes ago"
                        .to_string(),
                    retry_at: Some(last + owner::MIN_RUN_GAP_MS),
                });
            }
        }
    }

    // One launch per owner at a time (a schedule tick racing a manual run).
    let claim_key = format!("owner:{owner_id}");
    {
        let mut g = ctx.inflight.lock().unwrap_or_else(|e| e.into_inner());
        if !g.insert(claim_key.clone()) {
            return Ok(Fired::Skipped {
                reason: "a run of this project is starting right now".to_string(),
                retry_at: Some(now + 60_000),
            });
        }
    }
    struct Release(crate::scheduler::InFlight, String);
    impl Drop for Release {
        fn drop(&mut self) {
            self.0
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&self.1);
        }
    }
    let _release = Release(ctx.inflight.clone(), claim_key);

    let app_data_dir = ctx.handle.state::<AppState>().app_data_dir.clone();
    let manual_path = owner::install_manual(&app_data_dir);
    let home = Path::new(&o.home_dir);
    if !home.join("GOAL.md").exists() {
        // The home was moved or deleted: re-seed it so the run has a footing.
        owner::scaffold_home(home, &o.name, &o.goal).map_err(err)?;
    }
    let workspaces = store.list_owner_workspaces(owner_id).map_err(err)?;
    let cwd = match req.workspace_dir.as_deref().map(normalize_dir) {
        Some(d) if d == o.home_dir || workspaces.iter().any(|w| w.dir == d) => d,
        Some(d) => {
            return Err(format!(
                "{d} is neither this project's home nor one of its linked repos"
            ))
        }
        None => o.home_dir.clone(),
    };
    let resolved = store.undelivered_owner_inbox(owner_id).map_err(err)?;
    if !req.message.trim().is_empty() {
        owner::append_feedback(home, &req.message, now).map_err(err)?;
    }
    let prompt = owner::build_run_prompt(&owner::RunContext {
        owner: &o,
        workspaces: &workspaces,
        kind: &req.kind,
        note: &req.note,
        message: &req.message,
        resolved: &resolved,
        manual_path: &manual_path,
        cwd: &cwd,
    });
    let label = match req.automation_id.as_deref() {
        Some(aid) => store
            .get_automation(aid)
            .ok()
            .flatten()
            .map(|a| a.name)
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| kind_label(&req.kind).to_string()),
        None => kind_label(&req.kind).to_string(),
    };
    let conv_id = Uuid::new_v4().to_string();
    let spec = RunSpec {
        title: format!("{} · {}", o.name, label).chars().take(80).collect(),
        workspace_dir: cwd,
        model: o.model.clone(),
        backend: o.backend.clone(),
        cli_model: o.cli_model.clone(),
        cli_effort: o.cli_effort.clone(),
        source_automation_id: req.automation_id.clone(),
        conversation_id: Some(conv_id.clone()),
        owner_id: Some(owner_id.to_string()),
    };
    // Record the run before the conversation row exists, so no list read can
    // see the row without its owner (it would flash in the main chat list).
    let started = now_ms();
    store
        .insert_owner_run(&OwnerRun {
            conversation_id: conv_id.clone(),
            owner_id: owner_id.to_string(),
            kind: req.kind.clone(),
            automation_id: req.automation_id.clone(),
            started_at: started,
            report: None,
            title: None,
        })
        .map_err(err)?;
    let conv = match crate::scheduler::launch(ctx, &spec, &prompt).await {
        Ok(conv) => conv,
        Err(e) => {
            store.delete_owner_run(&conv_id).ok();
            return Err(e);
        }
    };
    store
        .mark_owner_ran(owner_id, &conv.id, started)
        .map_err(err)?;
    if !resolved.is_empty() {
        let ids: Vec<String> = resolved.iter().map(|i| i.id.clone()).collect();
        store
            .mark_owner_inbox_delivered(&ids, started)
            .map_err(err)?;
        for id in &ids {
            if let Ok(Some(item)) = store.get_owner_inbox(id) {
                emit(&ctx.handle, AppEvent::OwnerInboxUpdated { item });
            }
        }
    }
    emit(
        &ctx.handle,
        AppEvent::OwnerRunStarted {
            owner_id: owner_id.to_string(),
            conversation: conv.clone(),
            prompt,
        },
    );
    emit_owner(&ctx.handle, owner_id);
    Ok(Fired::Started(Box::new(conv)))
}

/// A run the human asked for (Run now / Message owner). `message` is also
/// appended to FEEDBACK.md.
pub async fn run_now(
    handle: &AppHandle,
    id: &str,
    kind: &str,
    message: &str,
) -> Result<Conversation, String> {
    let ctx = handle.state::<AppState>().scheduler_ctx();
    let o = load(&ctx.store, id)?;
    // The first run of an unapproved owner is always onboarding.
    let kind = if o.activated_at.is_none() && kind != "message" {
        "onboard"
    } else {
        kind
    };
    match start_run(&ctx, id, RunRequest::adhoc(kind, message)).await? {
        Fired::Started(c) => Ok(*c),
        Fired::Skipped { reason, .. } => Err(reason),
    }
}

// ---- schedules ---------------------------------------------------------------

fn schedule_to_input(
    o: &Owner,
    s: &OwnerScheduleInput,
    enabled: bool,
) -> Result<AutomationInput, String> {
    owner::validate_run_kind(&s.kind)?;
    let check = s.check.as_deref().map(str::trim).unwrap_or("");
    if !check.is_empty() && !s.schedule.is_recurring() {
        return Err("a monitor needs a repeating schedule".into());
    }
    if check.is_empty() && s.kind == "monitor" {
        return Err("a monitor needs a `check` command".into());
    }
    if matches!(s.kind.as_str(), "onboard" | "message" | "inbox") {
        return Err(format!("{} runs can't be scheduled", s.kind));
    }
    if s.name.trim().is_empty() {
        return Err("schedule name is required".into());
    }
    s.schedule.validate()?;
    Ok(AutomationInput {
        name: s.name.trim().to_string(),
        prompt: s.note.clone(),
        workspace_dir: Some(
            s.workspace_dir
                .as_deref()
                .filter(|d| !d.trim().is_empty())
                .map(normalize_dir)
                .unwrap_or_else(|| o.home_dir.clone()),
        ),
        model: o.model.clone(),
        schedule: s.schedule.clone(),
        enabled,
        backend: o.backend.clone(),
        cli_model: o.cli_model.clone(),
        cli_effort: o.cli_effort.clone(),
        owner_id: Some(o.id.clone()),
        run_kind: Some(if check.is_empty() {
            s.kind.clone()
        } else {
            "monitor".into()
        }),
        check: Some(check.to_string()),
    })
}

fn check_schedule_dir(store: &Store, o: &Owner, s: &OwnerScheduleInput) -> Result<(), String> {
    if let Some(d) = s.workspace_dir.as_deref().filter(|d| !d.trim().is_empty()) {
        let d = normalize_dir(d);
        let linked = store.list_owner_workspaces(&o.id).map_err(err)?;
        if d != o.home_dir && !linked.iter().any(|w| w.dir == d) {
            return Err(format!(
                "{d} isn't linked to this project; link it first (`cetus rsi link`)"
            ));
        }
    }
    Ok(())
}

pub fn add_schedule(
    handle: &AppHandle,
    owner_id: &str,
    s: OwnerScheduleInput,
) -> Result<Automation, String> {
    let state = handle.state::<AppState>();
    let o = load(&state.store, owner_id)?;
    check_schedule_dir(&state.store, &o, &s)?;
    let a = crate::automation_api::create(handle, schedule_to_input(&o, &s, true)?)?;
    emit_owner(handle, owner_id);
    Ok(a)
}

fn owned_schedule(store: &Store, owner_id: &str, sched_id: &str) -> Result<Automation, String> {
    let a = store
        .get_automation(sched_id)
        .map_err(err)?
        .ok_or_else(|| format!("schedule not found: {sched_id}"))?;
    if a.owner_id.as_deref() != Some(owner_id) {
        return Err(format!(
            "schedule {sched_id} doesn't belong to this project"
        ));
    }
    Ok(a)
}

/// Merge a partial patch (`name`, `note`, `kind`, `schedule`, `workspaceDir`,
/// `enabled`, `check`) into one of the owner's schedules.
pub fn edit_schedule(
    handle: &AppHandle,
    owner_id: &str,
    sched_id: &str,
    patch: &Value,
) -> Result<Automation, String> {
    let state = handle.state::<AppState>();
    let o = load(&state.store, owner_id)?;
    let a = owned_schedule(&state.store, owner_id, sched_id)?;
    let obj = patch
        .as_object()
        .ok_or_else(|| "patch must be a JSON object".to_string())?;
    const FIELDS: [&str; 7] = [
        "name",
        "note",
        "kind",
        "schedule",
        "workspaceDir",
        "enabled",
        "check",
    ];
    if let Some(k) = obj.keys().find(|k| !FIELDS.contains(&k.as_str())) {
        return Err(format!(
            "unknown field {k:?} — editable fields: {}",
            FIELDS.join(", ")
        ));
    }
    let mut s = OwnerScheduleInput {
        name: obj
            .get("name")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or(a.name.clone()),
        note: obj
            .get("note")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or(a.prompt.clone()),
        kind: obj
            .get("kind")
            .and_then(Value::as_str)
            .map(str::to_string)
            .unwrap_or_else(|| {
                if a.run_kind.is_empty() {
                    "work".into()
                } else {
                    a.run_kind.clone()
                }
            }),
        schedule: match obj.get("schedule") {
            Some(v) => {
                serde_json::from_value(v.clone()).map_err(|e| format!("bad schedule: {e}"))?
            }
            None => a.schedule.clone(),
        },
        workspace_dir: obj
            .get("workspaceDir")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or(Some(a.workspace_dir.clone())),
        check: obj
            .get("check")
            .and_then(Value::as_str)
            .map(str::to_string)
            .or(a.monitor.as_ref().map(|m| m.command.clone())),
    };
    // Without its check, a monitor is a plain slot again.
    if s.kind == "monitor" && s.check.as_deref().unwrap_or("").trim().is_empty() {
        s.kind = "work".into();
    }
    check_schedule_dir(&state.store, &o, &s)?;
    let enabled = obj
        .get("enabled")
        .and_then(Value::as_bool)
        .unwrap_or(a.enabled);
    let updated =
        crate::automation_api::update(handle, sched_id, schedule_to_input(&o, &s, enabled)?)?;
    emit_owner(handle, owner_id);
    Ok(updated)
}

pub fn remove_schedule(handle: &AppHandle, owner_id: &str, sched_id: &str) -> Result<(), String> {
    let state = handle.state::<AppState>();
    owned_schedule(&state.store, owner_id, sched_id)?;
    crate::automation_api::delete(handle, sched_id)?;
    emit_owner(handle, owner_id);
    Ok(())
}

// ---- inbox ---------------------------------------------------------------------

pub fn ask(
    handle: &AppHandle,
    owner_id: &str,
    conversation_id: Option<String>,
    kind: &str,
    title: &str,
    body: &str,
    payload: Option<Value>,
) -> Result<OwnerInboxItem, String> {
    if !matches!(kind, "question" | "approval" | "blocker" | "charter") {
        return Err(format!(
            "invalid kind {kind:?} (expected approval | question | blocker)"
        ));
    }
    if title.trim().is_empty() {
        return Err("title is required".into());
    }
    let state = handle.state::<AppState>();
    let o = load(&state.store, owner_id)?;
    let item = OwnerInboxItem {
        id: format!("inb_{}", &Uuid::new_v4().simple().to_string()[..12]),
        owner_id: owner_id.to_string(),
        kind: kind.to_string(),
        title: title.trim().chars().take(200).collect(),
        body: body.to_string(),
        payload,
        status: "open".into(),
        response: None,
        conversation_id: conversation_id.filter(|c| !c.is_empty()),
        created_at: now_ms(),
        resolved_at: None,
        delivered_at: None,
    };
    state.store.insert_owner_inbox(&item).map_err(err)?;
    emit(
        handle,
        AppEvent::OwnerInboxAdded {
            item: item.clone(),
            owner_name: o.name.clone(),
        },
    );
    // Desktop notification; clicking opens the run that asked.
    handle.host_call(
        "notify",
        serde_json::json!({
            "title": o.name,
            "body": item.title,
            "conversationId": item.conversation_id,
        }),
    );
    emit_owner(handle, owner_id);
    Ok(item)
}

/// The onboarding charter: a summary for the human plus the schedules to
/// create on approval. Schedules are validated now so the owner hears about
/// mistakes while it can still fix them.
pub fn file_charter(
    handle: &AppHandle,
    owner_id: &str,
    conversation_id: Option<String>,
    charter: &Value,
) -> Result<OwnerInboxItem, String> {
    let state = handle.state::<AppState>();
    let o = load(&state.store, owner_id)?;
    let summary = charter
        .get("summary")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "charter needs a `summary`".to_string())?;
    let schedules: Vec<OwnerScheduleInput> = match charter.get("schedules") {
        Some(v) => {
            serde_json::from_value(v.clone()).map_err(|e| format!("bad `schedules`: {e}"))?
        }
        None => Vec::new(),
    };
    for s in &schedules {
        check_schedule_dir(&state.store, &o, s)?;
        schedule_to_input(&o, s, true)?;
    }
    // A newer charter replaces an open older one.
    for old in state
        .store
        .list_owner_inbox(Some(owner_id), 100)
        .map_err(err)?
        .into_iter()
        .filter(|i| i.kind == "charter" && i.status == "open")
    {
        state
            .store
            .resolve_owner_inbox(&old.id, "dismissed", Some("superseded"), now_ms())
            .map_err(err)?;
        if let Ok(Some(item)) = state.store.get_owner_inbox(&old.id) {
            emit(handle, AppEvent::OwnerInboxUpdated { item });
        }
    }
    ask(
        handle,
        owner_id,
        conversation_id,
        "charter",
        &format!("Approve charter for {}", o.name),
        summary,
        Some(serde_json::json!({ "schedules": schedules })),
    )
}

/// The human's decision on an inbox item. `decision`: approve | reject |
/// answer | dismiss. Approving a charter activates the owner and creates its
/// schedules. Anything but a dismissal starts a run so the owner acts on it.
pub async fn resolve(
    handle: &AppHandle,
    item_id: &str,
    decision: &str,
    response: Option<String>,
) -> Result<OwnerInboxItem, String> {
    let state = handle.state::<AppState>();
    let item = state
        .store
        .get_owner_inbox(item_id)
        .map_err(err)?
        .ok_or_else(|| format!("inbox item not found: {item_id}"))?;
    if item.status != "open" {
        return Err(format!("already {}", item.status));
    }
    let status = match decision {
        "approve" => "approved",
        "reject" => "rejected",
        "answer" => "answered",
        "dismiss" => "dismissed",
        other => return Err(format!("invalid decision {other:?}")),
    };
    let response = response
        .map(|r| r.trim().to_string())
        .filter(|r| !r.is_empty());
    let o = load(&state.store, &item.owner_id)?;
    let now = now_ms();

    let mut run_kind = "inbox";
    if item.kind == "charter" && status == "approved" {
        let schedules: Vec<OwnerScheduleInput> = item
            .payload
            .as_ref()
            .and_then(|p| p.get("schedules"))
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or_default();
        for s in &schedules {
            crate::automation_api::create(handle, schedule_to_input(&o, s, true)?)?;
        }
        let next = if o.status == "paused" {
            "paused"
        } else {
            "active"
        };
        state
            .store
            .set_owner_status(&o.id, next, Some(now), now)
            .map_err(err)?;
        run_kind = "work";
    }
    state
        .store
        .resolve_owner_inbox(item_id, status, response.as_deref(), now)
        .map_err(err)?;
    let updated = state
        .store
        .get_owner_inbox(item_id)
        .map_err(err)?
        .ok_or_else(|| "inbox item vanished".to_string())?;
    emit(
        handle,
        AppEvent::OwnerInboxUpdated {
            item: updated.clone(),
        },
    );
    emit_owner(handle, &o.id);

    // Hand the decision to the owner now rather than at its next slot. A
    // rejected charter goes back to the onboarding chat instead.
    // While onboarding, answers to ordinary questions wait for the next run:
    // the human is already talking to the owner in the onboarding chat.
    let acts_now = o.activated_at.is_some() || item.kind == "charter";
    if status != "dismissed" && o.status != "paused" && acts_now {
        let kind = if item.kind == "charter" && status != "approved" {
            "onboard"
        } else {
            run_kind
        };
        let ctx = state.scheduler_ctx();
        if let Err(e) = start_run(&ctx, &o.id, RunRequest::adhoc(kind, "")).await {
            tracing::warn!(
                "owner {}: follow-up run after inbox decision failed: {e}",
                o.id
            );
        }
    }
    Ok(updated)
}

// ---- reports & metrics ---------------------------------------------------------

pub fn report(
    handle: &AppHandle,
    owner_id: &str,
    conversation_id: &str,
    mut report: OwnerReport,
) -> Result<OwnerView, String> {
    if report.summary.trim().is_empty() {
        return Err("report needs a `summary`".into());
    }
    let state = handle.state::<AppState>();
    let o = load(&state.store, owner_id)?;
    let now = now_ms();
    report.at = now;
    let points: Vec<MetricPoint> = report
        .metrics
        .iter()
        .filter(|(_, v)| v.is_finite())
        .map(|(k, v)| MetricPoint {
            ts: now,
            name: k.clone(),
            value: *v,
        })
        .collect();
    owner::append_metrics(Path::new(&o.home_dir), &points).map_err(err)?;
    if !conversation_id.is_empty() {
        state
            .store
            .set_owner_run_report(conversation_id, &report)
            .map_err(err)?;
    }
    state
        .store
        .set_owner_report(owner_id, &report, now)
        .map_err(err)?;
    emit_owner(handle, owner_id);
    get(&state.store, owner_id)
}

pub fn metric(
    handle: &AppHandle,
    owner_id: &str,
    name: &str,
    value: f64,
) -> Result<MetricPoint, String> {
    let name = name.trim();
    if name.is_empty() || !value.is_finite() {
        return Err("metric needs a name and a finite number".into());
    }
    let state = handle.state::<AppState>();
    let o = load(&state.store, owner_id)?;
    let p = MetricPoint {
        ts: now_ms(),
        name: name.to_string(),
        value,
    };
    owner::append_metrics(Path::new(&o.home_dir), std::slice::from_ref(&p)).map_err(err)?;
    emit_owner(handle, owner_id);
    Ok(p)
}
