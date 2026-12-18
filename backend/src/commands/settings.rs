use super::{
    err, now_ms, secrets, AppHandle, AppState, Automation, AutomationInput, CmdResult,
    Conversation, ModelChoice, Serialize, State, Value,
};

#[host::command]
pub async fn set_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    workspace_dir: String,
) -> CmdResult<Conversation> {
    let workspace_dir = crate::folders::ensure_workspace(&app, &workspace_dir)?
        .to_string_lossy()
        .to_string();
    state
        .store
        .set_workspace(&id, &workspace_dir, now_ms())
        .map_err(err)?;
    let conv = state
        .store
        .get(&id)
        .map_err(err)?
        .ok_or_else(|| "conversation not found".to_string())?;
    // The pi process pinned to this conv was spawned with the *old* cwd.
    // Drop it; next interaction lazy-spawns with the new cwd.
    state.kill_pi(&id).await;
    state.kill_claude_session(&id);
    state.kill_codex_session(&id);
    state.kill_acp_session(&id);
    Ok(conv)
}

#[host::command]
pub async fn set_model_choice(
    state: State<'_, AppState>,
    id: String,
    choice: ModelChoice,
) -> CmdResult<Conversation> {
    state.store.set_model(&id, &choice, now_ms()).map_err(err)?;
    // If pi is already running for this conv, push the new choice through
    // immediately. If it's cold, the next pi_for() will pick it up from the
    // freshly persisted row.
    if let Some(pi) = state.pi_existing(&id).await {
        crate::model_bridge::apply_choice(&pi, &state.store, &choice)
            .await
            .map_err(err)?;
    }
    state
        .store
        .get(&id)
        .map_err(err)?
        .ok_or_else(|| "conversation not found".to_string())
}

#[host::command]
pub async fn get_model_choice(state: State<'_, AppState>, id: String) -> CmdResult<ModelChoice> {
    let conv = state
        .store
        .get(&id)
        .map_err(err)?
        .ok_or_else(|| "conversation not found".to_string())?;
    Ok(conv.model)
}

#[host::command]
pub async fn extension_ui_respond(
    state: State<'_, AppState>,
    conversation_id: String,
    id: String,
    payload: Value,
) -> CmdResult<()> {
    let mut obj = match payload {
        Value::Object(m) => m,
        _ => return Err("payload must be a JSON object".into()),
    };
    obj.insert(
        "type".to_string(),
        Value::String("extension_ui_response".to_string()),
    );
    obj.insert("id".to_string(), Value::String(id));
    let pi = state
        .pi_existing(&conversation_id)
        .await
        .ok_or_else(|| format!("no pi running for conversation {conversation_id}"))?;
    pi.notify(Value::Object(obj)).await.map_err(err)
}

#[host::command]
pub async fn list_api_keys() -> CmdResult<Vec<String>> {
    Ok(secrets::KNOWN_PROVIDERS
        .iter()
        .filter(|(prov, _)| secrets::has(prov))
        .map(|(prov, _)| (*prov).to_string())
        .collect())
}

#[host::command]
pub async fn list_api_keys_masked() -> CmdResult<std::collections::HashMap<String, String>> {
    let mut out = std::collections::HashMap::new();
    for (prov, _) in secrets::KNOWN_PROVIDERS {
        if let Ok(Some(raw)) = secrets::get(prov) {
            out.insert((*prov).to_string(), secrets::mask(&raw));
        }
    }
    Ok(out)
}

/// Return the full, unmasked key for a provider so the user can copy it back
/// out. These are the user's own keys on their own machine; the masked preview
/// (list_api_keys_masked) is still the default the UI shows.
#[host::command]
pub async fn reveal_api_key(provider: String) -> CmdResult<Option<String>> {
    secrets::get(&provider).map_err(err)
}

#[host::command]
pub async fn set_api_key(
    state: State<'_, AppState>,
    provider: String,
    key: String,
) -> CmdResult<()> {
    if !secrets::KNOWN_PROVIDERS.iter().any(|(p, _)| *p == provider) {
        return Err(format!("unknown provider: {provider}"));
    }
    if key.is_empty() {
        secrets::delete(&provider).map_err(err)?;
    } else {
        secrets::set(&provider, &key).map_err(err)?;
    }
    // Kill every pi so the next interaction respawns with the new env.
    state.kill_all().await;
    state.kill_all_cli_sessions();
    Ok(())
}

#[host::command]
pub async fn delete_api_key(state: State<'_, AppState>, provider: String) -> CmdResult<()> {
    secrets::delete(&provider).map_err(err)?;
    state.kill_all().await;
    state.kill_all_cli_sessions();
    Ok(())
}

#[host::command]
pub async fn list_automations(state: State<'_, AppState>) -> CmdResult<Vec<Automation>> {
    crate::automation_api::list(&state)
}

#[host::command]
pub async fn create_automation(app: AppHandle, input: AutomationInput) -> CmdResult<Automation> {
    crate::automation_api::create(&app, input)
}

#[host::command]
pub async fn update_automation(
    app: AppHandle,
    id: String,
    input: AutomationInput,
) -> CmdResult<Automation> {
    crate::automation_api::update(&app, &id, input)
}

#[host::command]
pub async fn delete_automation(app: AppHandle, id: String) -> CmdResult<()> {
    crate::automation_api::delete(&app, &id)
}

#[host::command]
pub async fn set_automation_enabled(
    app: AppHandle,
    id: String,
    enabled: bool,
) -> CmdResult<Automation> {
    crate::automation_api::set_enabled(&app, &id, enabled)
}

#[host::command]
pub async fn run_automation_now(state: State<'_, AppState>, id: String) -> CmdResult<Conversation> {
    let ctx = state.scheduler_ctx();
    crate::scheduler::run_now(&ctx, &id).await
}

// ---- owners ---------------------------------------------------------------
//
// Thin wrappers over `owner_api`, which also backs `cetus owner …`.

use crate::owner::{
    MetricPoint, OwnerInboxItem, OwnerInput, OwnerPatch, OwnerRun, OwnerScheduleInput, OwnerView,
    OwnerWorkspace,
};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedOwner {
    owner: OwnerView,
    conversation: Option<Conversation>,
}

#[host::command]
pub async fn list_owners(state: State<'_, AppState>) -> CmdResult<Vec<OwnerView>> {
    crate::owner_api::list(&state.store)
}

#[host::command]
pub async fn get_owner(state: State<'_, AppState>, id: String) -> CmdResult<OwnerView> {
    crate::owner_api::get(&state.store, &id)
}

#[host::command]
pub async fn create_owner(app: AppHandle, input: OwnerInput) -> CmdResult<CreatedOwner> {
    let (owner, conversation) = crate::owner_api::create(&app, input).await?;
    Ok(CreatedOwner {
        owner,
        conversation,
    })
}

#[host::command]
pub async fn update_owner(app: AppHandle, id: String, patch: OwnerPatch) -> CmdResult<OwnerView> {
    crate::owner_api::update(&app, &id, patch)
}

/// Returns the home directory, which is left on disk.
#[host::command]
pub async fn delete_owner(app: AppHandle, id: String) -> CmdResult<String> {
    crate::owner_api::delete(&app, &id)
}

#[host::command]
pub async fn set_owner_paused(app: AppHandle, id: String, paused: bool) -> CmdResult<OwnerView> {
    crate::owner_api::set_paused(&app, &id, paused)
}

#[host::command]
pub async fn link_owner_workspace(
    app: AppHandle,
    id: String,
    workspace: OwnerWorkspace,
) -> CmdResult<OwnerView> {
    crate::owner_api::link(&app, &id, workspace)
}

#[host::command]
pub async fn unlink_owner_workspace(
    app: AppHandle,
    id: String,
    dir: String,
) -> CmdResult<OwnerView> {
    crate::owner_api::unlink(&app, &id, &dir)
}

#[host::command]
pub async fn run_owner_now(app: AppHandle, id: String, kind: String) -> CmdResult<Conversation> {
    crate::owner_api::run_now(&app, &id, &kind, "").await
}

#[host::command]
pub async fn message_owner(app: AppHandle, id: String, message: String) -> CmdResult<Conversation> {
    if message.trim().is_empty() {
        return Err("message is empty".into());
    }
    crate::owner_api::run_now(&app, &id, "message", &message).await
}

#[host::command]
pub async fn list_owner_runs(state: State<'_, AppState>, id: String) -> CmdResult<Vec<OwnerRun>> {
    crate::owner_api::runs(&state.store, &id, 200)
}

#[host::command]
pub async fn owner_metrics(state: State<'_, AppState>, id: String) -> CmdResult<Vec<MetricPoint>> {
    crate::owner_api::metrics(&state.store, &id)
}

#[host::command]
pub async fn list_owner_schedules(
    state: State<'_, AppState>,
    id: String,
) -> CmdResult<Vec<Automation>> {
    crate::owner_api::schedules(&state.store, &id)
}

#[host::command]
pub async fn add_owner_schedule(
    app: AppHandle,
    id: String,
    input: OwnerScheduleInput,
) -> CmdResult<Automation> {
    crate::owner_api::add_schedule(&app, &id, input)
}

#[host::command]
pub async fn edit_owner_schedule(
    app: AppHandle,
    id: String,
    schedule_id: String,
    patch: Value,
) -> CmdResult<Automation> {
    crate::owner_api::edit_schedule(&app, &id, &schedule_id, &patch)
}

#[host::command]
pub async fn remove_owner_schedule(
    app: AppHandle,
    id: String,
    schedule_id: String,
) -> CmdResult<()> {
    crate::owner_api::remove_schedule(&app, &id, &schedule_id)
}

/// `id` None → every owner's inbox.
#[host::command]
pub async fn list_owner_inbox(
    state: State<'_, AppState>,
    id: Option<String>,
) -> CmdResult<Vec<OwnerInboxItem>> {
    crate::owner_api::inbox(&state.store, id.as_deref())
}

#[host::command]
pub async fn resolve_owner_inbox(
    app: AppHandle,
    item_id: String,
    decision: String,
    response: Option<String>,
) -> CmdResult<OwnerInboxItem> {
    crate::owner_api::resolve(&app, &item_id, &decision, response).await
}

#[host::command]
pub async fn read_owner_file(
    state: State<'_, AppState>,
    id: String,
    name: String,
) -> CmdResult<String> {
    crate::owner_api::read_file(&state.store, &id, &name)
}

#[host::command]
pub async fn write_owner_file(
    state: State<'_, AppState>,
    id: String,
    name: String,
    text: String,
) -> CmdResult<()> {
    crate::owner_api::write_file(&state.store, &id, &name, &text)
}

// ---- screen-context collection (Rewind-like) ------------------------------

#[host::command]
pub async fn get_capture_settings(
    state: State<'_, AppState>,
) -> CmdResult<crate::capture::CaptureSettings> {
    Ok(crate::capture::load_settings(&state.store))
}

#[host::command]
pub async fn set_capture_settings(
    state: State<'_, AppState>,
    settings: crate::capture::CaptureSettings,
) -> CmdResult<()> {
    crate::capture::save_settings(&state.store, &settings).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureStats {
    pub enabled: bool,
    pub count: i64,
}

#[host::command]
pub async fn capture_stats(state: State<'_, AppState>) -> CmdResult<CaptureStats> {
    let enabled = crate::capture::load_settings(&state.store).enabled;
    let count = state.store.screenshots_count().map_err(err)?;
    Ok(CaptureStats { enabled, count })
}

#[host::command]
pub async fn recent_screenshots(
    state: State<'_, AppState>,
    limit: Option<u32>,
    before_ts: Option<i64>,
) -> CmdResult<Vec<crate::store::Screenshot>> {
    state
        .store
        .recent_screenshots(limit.unwrap_or(50), before_ts)
        .map_err(err)
}

#[host::command]
pub async fn search_screenshots(
    state: State<'_, AppState>,
    query: String,
    since_ts: Option<i64>,
    limit: Option<u32>,
    before_ts: Option<i64>,
) -> CmdResult<Vec<crate::store::Screenshot>> {
    state
        .store
        .search_screenshots(
            &query,
            since_ts.unwrap_or(0),
            limit.unwrap_or(50),
            before_ts,
        )
        .map_err(err)
}

// ---- ambient text context (Littlebird-like AX collector) -------------------

#[host::command]
pub async fn get_ambient_settings(
    state: State<'_, AppState>,
) -> CmdResult<crate::ambient::AmbientSettings> {
    Ok(crate::ambient::load_settings(&state.store))
}

#[host::command]
pub async fn set_ambient_settings(
    state: State<'_, AppState>,
    settings: crate::ambient::AmbientSettings,
) -> CmdResult<()> {
    crate::ambient::save_settings(&state.store, &settings).map_err(err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AmbientStats {
    pub enabled: bool,
    pub count: i64,
}

#[host::command]
pub async fn ambient_stats(state: State<'_, AppState>) -> CmdResult<AmbientStats> {
    let enabled = crate::ambient::load_settings(&state.store).enabled;
    let count = state.store.ax_context_count().map_err(err)?;
    Ok(AmbientStats { enabled, count })
}

#[host::command]
pub async fn recent_ambient_context(
    state: State<'_, AppState>,
    limit: Option<u32>,
    before_ts: Option<i64>,
) -> CmdResult<Vec<crate::store::AxContextEntry>> {
    state
        .store
        .recent_ax_context(limit.unwrap_or(50), before_ts)
        .map_err(err)
}

#[host::command]
pub async fn search_ambient_context(
    state: State<'_, AppState>,
    query: String,
    since_ts: Option<i64>,
    limit: Option<u32>,
    before_ts: Option<i64>,
) -> CmdResult<Vec<crate::store::AxContextEntry>> {
    state
        .store
        .search_ax_context(
            &query,
            since_ts.unwrap_or(0),
            limit.unwrap_or(50),
            before_ts,
        )
        .map_err(err)
}

#[host::command]
pub async fn clear_ambient_history(state: State<'_, AppState>) -> CmdResult<()> {
    state.store.clear_ax_context().map_err(err)
}

/// The compressed recent-activity block the composer injects (inner text of the
/// `<context source="cetus-ambient">` fence). Null when the collector is off or
/// the rolling window is empty — the composer simply sends the bare prompt.
#[host::command]
pub async fn ambient_recent_summary(state: State<'_, AppState>) -> CmdResult<Option<String>> {
    Ok(crate::ambient::recent_summary(&state.store))
}

/// Sync the native window appearance to the app's color theme. On macOS/Linux
/// this is app-wide, so it fixes the frosted vibrancy behind the launcher's
/// HUD glass when the user locks a theme that differs from the OS. `None`
/// (the "system" preference)
/// lets the OS drive it, which also keeps each webview's `prefers-color-scheme`
/// tracking the system for live updates. Best-effort — a missing window or an
/// unsupported platform is a no-op.
#[host::command]
pub async fn set_theme_appearance(app: host::AppHandle, preference: String) -> CmdResult<()> {
    use host::Manager;
    let theme = match preference.as_str() {
        "light" => Some(host::Theme::Light),
        "dark" => Some(host::Theme::Dark),
        _ => None,
    };
    // App-wide on macOS, so one window is enough; fall back if main is gone.
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_theme(theme);
    } else if let Some(w) = app.get_webview_window("quick") {
        let _ = w.set_theme(theme);
    }
    Ok(())
}
