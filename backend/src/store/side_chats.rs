//! Side chat persistence. The DDL lives in `sql/0003_side_chats.sql` and is
//! applied additively at open.

use super::{params, row_to_conversation, Conversation, Result, Store, CONVERSATION_COLS};

pub(super) const SIDE_CHATS_SQL: &str = include_str!("sql/0003_side_chats.sql");

impl Store {
    /// Tie a just-inserted conversation to the chat it was opened from.
    pub fn insert_side_chat(&self, id: &str, parent_id: &str, ts: i64) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO side_chats (conversation_id, parent_id, created_at) VALUES (?1, ?2, ?3)",
            params![id, parent_id, ts],
        )?;
        Ok(())
    }

    /// A chat's side chats, newest activity first.
    pub fn list_side_chats(&self, parent_id: &str) -> Result<Vec<Conversation>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(&format!(
            "SELECT {CONVERSATION_COLS} FROM conversations c
             JOIN side_chats s ON s.conversation_id = c.id
             WHERE s.parent_id = ?1 ORDER BY c.updated_at DESC"
        ))?;
        let rows = stmt.query_map(params![parent_id], row_to_conversation)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Turn a side chat into a chat of its own. What its agent already knew
    /// from the parent becomes visible history: the parent's rows up to the
    /// moment the side chat opened go in front of its own.
    pub fn promote_side_chat(&self, id: &str) -> Result<()> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        let (parent, opened): (String, i64) = tx.query_row(
            "SELECT parent_id, created_at FROM side_chats WHERE conversation_id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        let last_own: i64 = tx.query_row(
            "SELECT COALESCE(MAX(id), 0) FROM cli_messages WHERE conversation_id = ?1",
            params![id],
            |r| r.get(0),
        )?;
        // Rows read back in id order, so the side chat's own are re-appended
        // after the parent's.
        tx.execute(
            "INSERT INTO cli_messages (conversation_id, message_json, resume_before, created_at)
             SELECT ?1, message_json, resume_before, created_at FROM cli_messages
             WHERE conversation_id = ?2 AND created_at <= ?3 ORDER BY id ASC",
            params![id, parent, opened],
        )?;
        tx.execute(
            "INSERT INTO cli_messages (conversation_id, message_json, resume_before, created_at)
             SELECT ?1, message_json, resume_before, created_at FROM cli_messages
             WHERE conversation_id = ?1 AND id <= ?2 ORDER BY id ASC",
            params![id, last_own],
        )?;
        tx.execute(
            "DELETE FROM cli_messages WHERE conversation_id = ?1 AND id <= ?2",
            params![id, last_own],
        )?;
        tx.execute(
            "DELETE FROM side_chats WHERE conversation_id = ?1",
            params![id],
        )?;
        tx.commit()?;
        Ok(())
    }
}
