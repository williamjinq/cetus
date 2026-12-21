use super::{params, OptionalExtension, Result, Store};
use serde::{Deserialize, Serialize};

/// The runtime session a forked conversation branches from on its first turn.
/// The vendor CLIs branch a session as it is at that moment, so the fork is
/// only faithful while the source hasn't moved past the fork point.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PendingFork {
    pub backend: String,
    pub token: String,
    pub source_id: String,
    /// The source's newest transcript row when it was forked.
    pub source_last_row: i64,
    /// Rows copied into the fork; more means the fork already had a turn.
    pub copied_rows: i64,
}

impl Store {
    // ---- cli_messages (claude-code / codex transcripts) ---------------------

    /// Append one PiMessage-shaped JSON value to a CLI conversation's transcript.
    /// `resume_before` should be set on user rows only: the backend resume token
    /// in effect before the turn this message opens (empty conversation → None).
    pub fn append_cli_message(
        &self,
        conv_id: &str,
        message: &serde_json::Value,
        resume_before: Option<&str>,
        ts: i64,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO cli_messages (conversation_id, message_json, resume_before, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![conv_id, message.to_string(), resume_before, ts],
        )?;
        Ok(())
    }

    /// A CLI conversation's full transcript, oldest first, as PiMessage JSON.
    /// Each message carries the row's `created_at` as a `timestamp` field (ms)
    /// so reloaded history keeps real wall-clock times — the activity fold's
    /// "Worked for Xs" duration is derived from these on the frontend.
    pub fn list_cli_messages(&self, conv_id: &str) -> Result<Vec<serde_json::Value>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT message_json, created_at FROM cli_messages WHERE conversation_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt.query_map(params![conv_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        let mut out = Vec::new();
        for r in rows {
            let (json, ts) = r?;
            if let Ok(mut v) = serde_json::from_str::<serde_json::Value>(&json) {
                if let Some(obj) = v.as_object_mut() {
                    obj.entry("timestamp").or_insert(ts.into());
                }
                out.push(v);
            }
        }
        Ok(out)
    }

    /// A CLI conversation's transcript with row-level detail, oldest first:
    /// (row id, message JSON, resume token stored on the row). Fork truncation
    /// needs the per-row resume tokens; plain rendering uses
    /// [`Self::list_cli_messages`].
    pub fn list_cli_rows(
        &self,
        conv_id: &str,
    ) -> Result<Vec<(i64, serde_json::Value, Option<String>)>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, message_json, resume_before FROM cli_messages
             WHERE conversation_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt.query_map(params![conv_id], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, Option<String>>(2)?,
            ))
        })?;
        let mut out = Vec::new();
        for r in rows {
            let (id, json, resume) = r?;
            if let Ok(v) = serde_json::from_str(&json) {
                out.push((id, v, resume));
            }
        }
        Ok(out)
    }

    /// The most recent user row of a CLI conversation:
    /// (row id, message JSON, resume token in effect before that turn).
    pub fn last_cli_user_message(
        &self,
        conv_id: &str,
    ) -> Result<Option<(i64, serde_json::Value, Option<String>)>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, message_json, resume_before FROM cli_messages
             WHERE conversation_id = ?1
               AND json_extract(message_json, '$.role') = 'user'
             ORDER BY id DESC LIMIT 1",
        )?;
        let row = stmt
            .query_row(params![conv_id], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                ))
            })
            .optional()?;
        Ok(row.and_then(|(id, json, resume)| {
            serde_json::from_str(&json).ok().map(|v| (id, v, resume))
        }))
    }

    /// Remember (or with None, forget) the session `conv_id` branches from.
    pub fn set_pending_fork(&self, conv_id: &str, fork: Option<&PendingFork>) -> Result<()> {
        let raw = fork
            .and_then(|f| serde_json::to_string(f).ok())
            .unwrap_or_default();
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE conversations SET pending_fork = ?1 WHERE id = ?2",
            params![raw, conv_id],
        )?;
        Ok(())
    }

    /// The session `conv_id`'s next turn should branch from. None when it isn't
    /// an unstarted fork on `backend`, or when the source has moved on since
    /// (the caller then replays the copied transcript instead). The source
    /// being mid-turn shows up here too: its user row is written up front.
    pub fn pending_fork(&self, conv_id: &str, backend: &str) -> Result<Option<PendingFork>> {
        let conn = self.read_conn.lock().unwrap();
        let raw: Option<String> = conn
            .query_row(
                "SELECT pending_fork FROM conversations WHERE id = ?1",
                params![conv_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(fork) = raw.and_then(|raw| serde_json::from_str::<PendingFork>(&raw).ok()) else {
            return Ok(None);
        };
        let (rows, source_last): (i64, Option<i64>) = conn.query_row(
            "SELECT (SELECT COUNT(*) FROM cli_messages WHERE conversation_id = ?1),
                    (SELECT MAX(id) FROM cli_messages WHERE conversation_id = ?2)",
            params![conv_id, fork.source_id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        Ok((fork.backend == backend
            && rows == fork.copied_rows
            && source_last == Some(fork.source_last_row))
        .then_some(fork))
    }

    /// Drop transcript rows from `from_id` (inclusive) on — the retry rollback.
    pub fn delete_cli_messages_from(&self, conv_id: &str, from_id: i64) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM cli_messages WHERE conversation_id = ?1 AND id >= ?2",
            params![conv_id, from_id],
        )?;
        Ok(())
    }

    /// Drop a conversation's whole CLI transcript (conversation deletion).
    pub fn delete_cli_messages(&self, conv_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM cli_messages WHERE conversation_id = ?1",
            params![conv_id],
        )?;
        Ok(())
    }

    /// Copy the first `limit` transcript rows (or all, when None) from one CLI
    /// conversation to another — the fork clone. Timestamps carry over so the
    /// fork reads as the same history.
    pub fn copy_cli_messages(&self, src: &str, dst: &str, limit: Option<usize>) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        match limit {
            Some(n) => conn.execute(
                "INSERT INTO cli_messages (conversation_id, message_json, resume_before, created_at)
                 SELECT ?2, message_json, resume_before, created_at FROM cli_messages
                 WHERE conversation_id = ?1 ORDER BY id ASC LIMIT ?3",
                params![src, dst, n as i64],
            )?,
            None => conn.execute(
                "INSERT INTO cli_messages (conversation_id, message_json, resume_before, created_at)
                 SELECT ?2, message_json, resume_before, created_at FROM cli_messages
                 WHERE conversation_id = ?1 ORDER BY id ASC",
                params![src, dst],
            )?,
        };
        Ok(())
    }
}
