//! What makes a side chat's turn different: which session it branches, and the
//! note that keeps its agent on the user's question.

use super::{AppState, Conversation};

/// Rides every message, not just the first. A side chat branched from a long
/// chat can compact almost at once, and a note given once would be summarized
/// away, leaving an agent that believes it is the main one. It is in the
/// message rather than the system prompt so the branch keeps the parent's
/// prompt cache.
const NOTE: &str = "<cetus-side-chat>\n\
    You are in a side chat next to the user's main chat. Everything before the side chat is the main chat's history: use \
    it as background, it is not your task. Answer the user's message below. Do not continue, redo \
    or take over the main chat's work, and do not change files or run commands with side effects \
    unless the user asks for that here.";

/// An unfinished turn isn't in the branched session, or only up to its last
/// saved step; without this the agent takes that for work nobody started.
const PARENT_RUNNING: &str = "\nThe main chat's agent is working on its latest request right now, \
    in this same folder. The history may not show its progress yet, so don't tell the user it \
    hasn't started: check the files if you need to know how far it got.";

/// `message` as a side chat's agent gets it. Slash commands go through bare:
/// the runtimes only recognize them at the start.
pub(crate) fn with_note(message: &str, parent_running: bool) -> String {
    if message.trim_start().starts_with('/') {
        message.to_string()
    } else {
        let running = if parent_running { PARENT_RUNNING } else { "" };
        format!("{NOTE}{running}\n</cetus-side-chat>\n\n{message}")
    }
}

/// The parent session a side chat's first turn branches, as it is right now.
/// None once the side chat has a session or a transcript of its own, or when
/// the parent has no session on the same runtime (its history is replayed as
/// text instead).
pub(crate) fn session_to_branch(state: &AppState, conv: &Conversation) -> Option<String> {
    let parent = state.store.get(conv.side_of.as_deref()?).ok().flatten()?;
    if !conv.session_file.is_empty() || parent.backend != conv.backend {
        return None;
    }
    if !state.store.list_cli_messages(&conv.id).ok()?.is_empty() {
        return None;
    }
    if !parent.session_file.is_empty() {
        return Some(parent.session_file);
    }
    // Still in its very first turn: the token is saved when that settles, but
    // the live session already knows it.
    match parent.backend.as_str() {
        "claude-code" => state.claude_session(&parent.id)?.session_id(),
        "codex" => state.codex_session(&parent.id)?.session_id(),
        _ => None,
    }
}

/// The history to replay when there is no session to resume or branch: for a
/// side chat, the parent's followed by its own.
pub(crate) fn replay_history(state: &AppState, conv: &Conversation) -> Vec<serde_json::Value> {
    let mut history = conv
        .side_of
        .as_deref()
        .and_then(|parent| state.store.list_cli_messages(parent).ok())
        .unwrap_or_default();
    history.extend(state.store.list_cli_messages(&conv.id).unwrap_or_default());
    history
}

#[cfg(test)]
mod tests {
    use super::with_note;

    #[test]
    fn note_leads_prose_but_not_slash_commands() {
        let noted = with_note("why this approach?", false);
        assert!(noted.starts_with("<cetus-side-chat>"));
        assert!(noted.ends_with("</cetus-side-chat>\n\nwhy this approach?"));
        assert!(!noted.contains("right now"));
        assert!(with_note("why?", true).contains("right now"));
        assert_eq!(with_note("/context", true), "/context");
    }
}
