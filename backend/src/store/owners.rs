//! Owner persistence: owners, their linked workspaces, inbox, and runs. The
//! DDL lives in `sql/0001_owners.sql` and is applied additively at open.

use super::{params, OptionalExtension, Result, Store};
use crate::model::{ModelChoice, ModelRef, ReasoningLevel};
use crate::owner::{Owner, OwnerInboxItem, OwnerReport, OwnerRun, OwnerWorkspace};

pub(super) const OWNERS_SQL: &str = include_str!("sql/0001_owners.sql");

const OWNER_COLS: &str = "id, name, goal, home_dir, status, autonomy, max_runs_per_day, \
    ds_model, reasoning, backend, cli_model, cli_effort, created_at, updated_at, activated_at, \
    last_run_at, last_conversation_id, run_count, stall_count, last_report_json";

fn row_to_owner(r: &rusqlite::Row<'_>) -> rusqlite::Result<Owner> {
    let model_str: String = r.get(7)?;
    let reasoning_str: String = r.get(8)?;
    let report_json: Option<String> = r.get(19)?;
    Ok(Owner {
        id: r.get(0)?,
        name: r.get(1)?,
        goal: r.get(2)?,
        home_dir: r.get(3)?,
        status: r.get(4)?,
        autonomy: r.get(5)?,
        max_runs_per_day: r.get(6)?,
        model: ModelChoice {
            model: ModelRef::parse(&model_str).unwrap_or_default(),
            reasoning: ReasoningLevel::parse(&reasoning_str).unwrap_or(ReasoningLevel::High),
        },
        backend: r.get(9)?,
        cli_model: r.get(10)?,
        cli_effort: r.get(11)?,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
        activated_at: r.get(14)?,
        last_run_at: r.get(15)?,
        last_conversation_id: r.get(16)?,
        run_count: r.get(17)?,
        stall_count: r.get(18)?,
        last_report: report_json.and_then(|j| serde_json::from_str::<OwnerReport>(&j).ok()),
    })
}

const INBOX_COLS: &str = "id, owner_id, kind, title, body, payload_json, status, response, \
    conversation_id, created_at, resolved_at, delivered_at";

fn row_to_inbox(r: &rusqlite::Row<'_>) -> rusqlite::Result<OwnerInboxItem> {
    let payload: Option<String> = r.get(5)?;
    Ok(OwnerInboxItem {
        id: r.get(0)?,
        owner_id: r.get(1)?,
        kind: r.get(2)?,
        title: r.get(3)?,
        body: r.get(4)?,
        payload: payload.and_then(|p| serde_json::from_str(&p).ok()),
        status: r.get(6)?,
        response: r.get(7)?,
        conversation_id: r.get(8)?,
        created_at: r.get(9)?,
        resolved_at: r.get(10)?,
        delivered_at: r.get(11)?,
    })
}

fn row_to_run(r: &rusqlite::Row<'_>) -> rusqlite::Result<OwnerRun> {
    let report: Option<String> = r.get(5)?;
    Ok(OwnerRun {
        conversation_id: r.get(0)?,
        owner_id: r.get(1)?,
        kind: r.get(2)?,
        automation_id: r.get(3)?,
        started_at: r.get(4)?,
        report: report.and_then(|j| serde_json::from_str(&j).ok()),
        title: r.get(6)?,
    })
}

impl Store {
    // ---- owners -----------------------------------------------------------

    pub fn insert_owner(&self, o: &Owner) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            &format!(
                "INSERT INTO owners ({OWNER_COLS}) VALUES \
                 (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)"
            ),
            params![
                o.id,
                o.name,
                o.goal,
                o.home_dir,
                o.status,
                o.autonomy,
                o.max_runs_per_day,
                o.model.model.to_persist(),
                o.model.reasoning.as_str(),
                o.backend,
                o.cli_model,
                o.cli_effort,
                o.created_at,
                o.updated_at,
                o.activated_at,
                o.last_run_at,
                o.last_conversation_id,
                o.run_count,
                o.stall_count,
                o.last_report
                    .as_ref()
                    .map(|r| serde_json::to_string(r).unwrap_or_default()),
            ],
        )?;
        Ok(())
    }

    /// Overwrite the user-editable config columns.
    pub fn update_owner_config(&self, o: &Owner) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE owners SET name=?2, goal=?3, autonomy=?4, max_runs_per_day=?5, ds_model=?6,
                reasoning=?7, backend=?8, cli_model=?9, cli_effort=?10, updated_at=?11
             WHERE id=?1",
            params![
                o.id,
                o.name,
                o.goal,
                o.autonomy,
                o.max_runs_per_day,
                o.model.model.to_persist(),
                o.model.reasoning.as_str(),
                o.backend,
                o.cli_model,
                o.cli_effort,
                o.updated_at,
            ],
        )?;
        Ok(())
    }

    pub fn set_owner_status(
        &self,
        id: &str,
        status: &str,
        activated_at: Option<i64>,
        ts: i64,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE owners SET status=?2, activated_at=COALESCE(activated_at, ?3), updated_at=?4
             WHERE id=?1",
            params![id, status, activated_at, ts],
        )?;
        Ok(())
    }

    pub fn mark_owner_ran(&self, id: &str, conv_id: &str, ts: i64) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE owners SET last_run_at=?2, last_conversation_id=?3, run_count=run_count+1,
                updated_at=?2 WHERE id=?1",
            params![id, ts, conv_id],
        )?;
        Ok(())
    }

    pub fn set_owner_report(&self, id: &str, report: &OwnerReport, ts: i64) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let json = serde_json::to_string(report)?;
        conn.execute(
            "UPDATE owners SET last_report_json=?2,
                stall_count = CASE WHEN ?3 THEN 0 ELSE stall_count + 1 END,
                updated_at=?4 WHERE id=?1",
            params![id, json, report.progressed, ts],
        )?;
        Ok(())
    }

    pub fn list_owners(&self) -> Result<Vec<Owner>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(&format!(
            "SELECT {OWNER_COLS} FROM owners ORDER BY created_at ASC"
        ))?;
        let rows = stmt.query_map([], row_to_owner)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn get_owner(&self, id: &str) -> Result<Option<Owner>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(&format!("SELECT {OWNER_COLS} FROM owners WHERE id=?1"))?;
        Ok(stmt.query_row(params![id], row_to_owner).optional()?)
    }

    /// Is `dir` some owner's home? Used to keep owner homes out of per-
    /// conversation worktree isolation (their memory must land in place).
    pub fn is_owner_home(&self, dir: &str) -> bool {
        let conn = self.read_conn.lock().unwrap();
        let dir = dir.trim_end_matches('/');
        conn.query_row(
            "SELECT 1 FROM owners WHERE rtrim(home_dir, '/') = ?1 LIMIT 1",
            params![dir],
            |_| Ok(()),
        )
        .optional()
        .ok()
        .flatten()
        .is_some()
    }

    /// Remove an owner and everything the app holds for it. Its schedules
    /// (automations) are removed by the caller so it can emit events.
    pub fn delete_owner(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM owner_workspaces WHERE owner_id=?1",
            params![id],
        )?;
        conn.execute("DELETE FROM owner_inbox WHERE owner_id=?1", params![id])?;
        conn.execute("DELETE FROM owner_runs WHERE owner_id=?1", params![id])?;
        conn.execute("DELETE FROM owners WHERE id=?1", params![id])?;
        Ok(())
    }

    // ---- workspaces -------------------------------------------------------

    pub fn list_owner_workspaces(&self, owner_id: &str) -> Result<Vec<OwnerWorkspace>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT dir, role FROM owner_workspaces WHERE owner_id=?1 ORDER BY created_at ASC",
        )?;
        let rows = stmt.query_map(params![owner_id], |r| {
            Ok(OwnerWorkspace {
                dir: r.get(0)?,
                role: r.get(1)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn upsert_owner_workspace(
        &self,
        owner_id: &str,
        w: &OwnerWorkspace,
        ts: i64,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO owner_workspaces (owner_id, dir, role, created_at) VALUES (?1,?2,?3,?4)
             ON CONFLICT(owner_id, dir) DO UPDATE SET role = excluded.role",
            params![owner_id, w.dir, w.role, ts],
        )?;
        Ok(())
    }

    pub fn delete_owner_workspace(&self, owner_id: &str, dir: &str) -> Result<usize> {
        let conn = self.conn.lock().unwrap();
        Ok(conn.execute(
            "DELETE FROM owner_workspaces WHERE owner_id=?1 AND dir=?2",
            params![owner_id, dir],
        )?)
    }

    // ---- inbox ------------------------------------------------------------

    pub fn insert_owner_inbox(&self, it: &OwnerInboxItem) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            &format!(
                "INSERT INTO owner_inbox ({INBOX_COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)"
            ),
            params![
                it.id,
                it.owner_id,
                it.kind,
                it.title,
                it.body,
                it.payload
                    .as_ref()
                    .map(|p| serde_json::to_string(p).unwrap_or_default()),
                it.status,
                it.response,
                it.conversation_id,
                it.created_at,
                it.resolved_at,
                it.delivered_at,
            ],
        )?;
        Ok(())
    }

    pub fn get_owner_inbox(&self, id: &str) -> Result<Option<OwnerInboxItem>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt =
            conn.prepare(&format!("SELECT {INBOX_COLS} FROM owner_inbox WHERE id=?1"))?;
        Ok(stmt.query_row(params![id], row_to_inbox).optional()?)
    }

    /// Open items first, then the most recent resolved ones (capped).
    pub fn list_owner_inbox(
        &self,
        owner_id: Option<&str>,
        limit: i64,
    ) -> Result<Vec<OwnerInboxItem>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(&format!(
            "SELECT {INBOX_COLS} FROM owner_inbox WHERE (?1 IS NULL OR owner_id = ?1)
             ORDER BY (status = 'open') DESC, COALESCE(resolved_at, created_at) DESC LIMIT ?2"
        ))?;
        let rows = stmt.query_map(params![owner_id, limit], row_to_inbox)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn count_open_owner_inbox(&self, owner_id: &str) -> Result<i64> {
        let conn = self.read_conn.lock().unwrap();
        Ok(conn.query_row(
            "SELECT COUNT(*) FROM owner_inbox WHERE owner_id=?1 AND status='open'",
            params![owner_id],
            |r| r.get(0),
        )?)
    }

    pub fn resolve_owner_inbox(
        &self,
        id: &str,
        status: &str,
        response: Option<&str>,
        ts: i64,
    ) -> Result<usize> {
        let conn = self.conn.lock().unwrap();
        Ok(conn.execute(
            "UPDATE owner_inbox SET status=?2, response=?3, resolved_at=?4
             WHERE id=?1 AND status='open'",
            params![id, status, response, ts],
        )?)
    }

    /// Resolved items whose answer hasn't been handed to a run yet.
    pub fn undelivered_owner_inbox(&self, owner_id: &str) -> Result<Vec<OwnerInboxItem>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(&format!(
            "SELECT {INBOX_COLS} FROM owner_inbox
             WHERE owner_id=?1 AND status != 'open' AND status != 'dismissed'
               AND delivered_at IS NULL
             ORDER BY resolved_at ASC"
        ))?;
        let rows = stmt.query_map(params![owner_id], row_to_inbox)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn mark_owner_inbox_delivered(&self, ids: &[String], ts: i64) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        for id in ids {
            conn.execute(
                "UPDATE owner_inbox SET delivered_at=?2 WHERE id=?1",
                params![id, ts],
            )?;
        }
        Ok(())
    }

    // ---- runs -------------------------------------------------------------

    pub fn insert_owner_run(&self, run: &OwnerRun) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT OR REPLACE INTO owner_runs
                (conversation_id, owner_id, kind, automation_id, started_at, report_json)
             VALUES (?1,?2,?3,?4,?5,NULL)",
            params![
                run.conversation_id,
                run.owner_id,
                run.kind,
                run.automation_id,
                run.started_at
            ],
        )?;
        Ok(())
    }

    /// Undo a run recorded ahead of a launch that then failed.
    pub fn delete_owner_run(&self, conversation_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "DELETE FROM owner_runs WHERE conversation_id=?1",
            params![conversation_id],
        )?;
        Ok(())
    }

    pub fn get_owner_run(&self, conversation_id: &str) -> Result<Option<OwnerRun>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT r.conversation_id, r.owner_id, r.kind, r.automation_id, r.started_at,
                    r.report_json, c.title
             FROM owner_runs r LEFT JOIN conversations c ON c.id = r.conversation_id
             WHERE r.conversation_id=?1",
        )?;
        Ok(stmt
            .query_row(params![conversation_id], row_to_run)
            .optional()?)
    }

    pub fn list_owner_runs(&self, owner_id: &str, limit: i64) -> Result<Vec<OwnerRun>> {
        let conn = self.read_conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT r.conversation_id, r.owner_id, r.kind, r.automation_id, r.started_at,
                    r.report_json, c.title
             FROM owner_runs r LEFT JOIN conversations c ON c.id = r.conversation_id
             WHERE r.owner_id=?1 ORDER BY r.started_at DESC LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![owner_id, limit], row_to_run)?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn count_owner_runs_since(&self, owner_id: &str, since: i64) -> Result<i64> {
        let conn = self.read_conn.lock().unwrap();
        Ok(conn.query_row(
            "SELECT COUNT(*) FROM owner_runs WHERE owner_id=?1 AND started_at >= ?2",
            params![owner_id, since],
            |r| r.get(0),
        )?)
    }

    pub fn set_owner_run_report(&self, conversation_id: &str, report: &OwnerReport) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE owner_runs SET report_json=?2 WHERE conversation_id=?1",
            params![conversation_id, serde_json::to_string(report)?],
        )?;
        Ok(())
    }
}
