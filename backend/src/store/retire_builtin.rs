//! One-way move of the built-in agent's data to an installed runtime.

use super::{params, Result, Store};
use std::path::Path;

const SQL: &str = include_str!("sql/0002_retire_builtin_agent.sql");

impl Store {
    /// Hand every chat, automation, and RSI project of the retired built-in
    /// agent to `runtime`. A chat's history is copied from its session file
    /// into `cli_messages`, so it still reads the same and the new runtime is
    /// given it as context. The session files themselves are left in place.
    pub fn retire_builtin_agent(&self, sessions_dir: &Path, runtime: &str) -> Result<()> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        let chats: Vec<(String, String, i64)> = {
            let mut stmt = tx.prepare(
                "SELECT id, session_file, updated_at FROM conversations
                 WHERE backend = 'pi' AND session_file <> ''",
            )?;
            let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
            rows.collect::<rusqlite::Result<_>>()?
        };
        for (id, session_file, updated_at) in chats {
            // `join` keeps an absolute path as is.
            let path = sessions_dir.join(&session_file);
            let raw = match std::fs::read_to_string(&path) {
                Ok(raw) => raw,
                Err(e) => {
                    tracing::warn!("no history to import for {id} ({}): {e}", path.display());
                    continue;
                }
            };
            for (message, ts) in session_messages(&raw) {
                tx.execute(
                    "INSERT INTO cli_messages (conversation_id, message_json, resume_before, created_at)
                     VALUES (?1, ?2, NULL, ?3)",
                    params![id, message.to_string(), ts.unwrap_or(updated_at)],
                )?;
            }
        }
        for statement in SQL.split_inclusive(';').filter(|s| s.contains(":runtime ")) {
            let mut stmt = tx.prepare(statement)?;
            stmt.execute(rusqlite::named_params! { ":runtime": runtime })?;
        }
        tx.commit()?;
        Ok(())
    }
}

/// The messages of a session JSONL, with each one's time in ms.
fn session_messages(raw: &str) -> Vec<(serde_json::Value, Option<i64>)> {
    raw.lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .filter(|entry| entry["type"] == "message")
        .filter_map(|mut entry| {
            let message = entry.get_mut("message")?.take();
            let ts = message["timestamp"].as_i64();
            message.is_object().then_some((message, ts))
        })
        .collect()
}
