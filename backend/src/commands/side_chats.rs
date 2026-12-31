//! Side chats: ask about a chat without interrupting it or adding to its
//! history. The first turn branches the parent's session as it stands at that
//! moment, mid-turn included (see `cli_backend::side_chat`).

use super::{err, now_ms, AppState, CmdResult, Conversation, State, SwitchResponse, Uuid};

#[host::command]
pub async fn start_side_chat(
    state: State<'_, AppState>,
    parent_id: String,
) -> CmdResult<Conversation> {
    let parent = state
        .store
        .get(&parent_id)
        .map_err(err)?
        .ok_or_else(|| "conversation not found".to_string())?;
    if parent.side_of.is_some() {
        return Err("a side chat can't have side chats of its own".to_string());
    }
    let id = Uuid::new_v4().to_string();
    let now = now_ms();
    let c = Conversation {
        id: id.clone(),
        title: String::new(),
        session_file: String::new(),
        created_at: now,
        updated_at: now,
        archived_at: None,
        unread_at: None,
        pinned_at: None,
        owner_id: None,
        side_of: Some(parent_id.clone()),
        source_automation_id: None,
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".to_string(),
        review_note: None,
        run_state: "idle".to_string(),
        // Same folder, runtime, model and effort as the parent.
        ..parent
    };
    // Linked first: a row that was never linked would surface as a stray chat.
    state
        .store
        .insert_side_chat(&id, &parent_id, now)
        .map_err(err)?;
    state.store.insert(&c).map_err(err)?;
    Ok(c)
}

#[host::command]
pub async fn list_side_chats(
    state: State<'_, AppState>,
    parent_id: String,
) -> CmdResult<Vec<Conversation>> {
    state.store.list_side_chats(&parent_id).map_err(err)
}

/// Make a side chat an ordinary chat in the sidebar.
#[host::command]
pub async fn promote_side_chat(
    state: State<'_, AppState>,
    id: String,
) -> CmdResult<SwitchResponse> {
    if state.cli_turn_active(&id) {
        return Err("Wait for the reply to finish first.".to_string());
    }
    let side = state
        .store
        .get(&id)
        .map_err(err)?
        .ok_or_else(|| "conversation not found".to_string())?;
    let parent = side.side_of.ok_or_else(|| "not a side chat".to_string())?;
    // Its session runs with a side chat's limits; the next turn starts one
    // with the normal settings.
    state.kill_claude_session(&id);
    state.kill_codex_session(&id);
    state.kill_acp_session(&id);
    state.store.promote_side_chat(&id).map_err(err)?;
    // It was working in the parent's worktree. Give it its own from there, as
    // a fork gets.
    let ws = std::path::PathBuf::from(&side.workspace_dir);
    if cetus_bridge::worktree::is_git_repo(&ws)
        && cetus_bridge::worktree::worktree_path(&ws, &parent)
            .join(".git")
            .exists()
    {
        let branch = cetus_bridge::worktree::branch_name(&parent);
        let _ = cetus_bridge::worktree::ensure_worktree(&ws, &id, Some(&branch));
    }
    let conversation = state
        .store
        .get(&id)
        .map_err(err)?
        .ok_or_else(|| "conversation not found".to_string())?;
    let messages = state.store.list_cli_messages(&id).map_err(err)?;
    Ok(SwitchResponse {
        conversation,
        messages,
    })
}
