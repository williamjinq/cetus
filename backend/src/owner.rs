//! Owners: an agent that owns a goal end to end.
//!
//! The progression is Session (one task) → Automation (the same prompt on a
//! timer) → Owner (a goal it keeps working toward). An owner has a home
//! directory holding its memory as plain files (goal, playbook, backlog,
//! journal, metrics), a set of linked repos it works in, its own schedules
//! (ordinary automations tagged with `owner_id`), and an inbox for the things
//! it needs from the human.
//!
//! Identity lives in the home directory, not in any prompt: switch the runtime,
//! the model, or the tools and it is still the same owner as long as its files
//! are there.
//!
//! This module owns the data model, the home-directory scaffold, the bundled
//! operating manual, and the per-run prompt. CRUD and side effects live in
//! `owner_api`; firing lives in `scheduler`.

use crate::model::ModelChoice;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// The operating manual every owner run reads first. Installed to
/// `<app_data_dir>/owner/MANUAL.md` so every runtime (pi, Claude Code, Codex…)
/// reads the same, always-current copy.
pub const MANUAL: &str = include_str!("owner_manual.md");

/// Files the app scaffolds in a fresh home and lets the UI read/edit.
pub const MEMORY_FILES: [&str; 7] = [
    "GOAL.md",
    "PLAYBOOK.md",
    "METHOD.md",
    "BACKLOG.md",
    "EXPERIMENTS.md",
    "FEEDBACK.md",
    "metrics.jsonl",
];

/// Minimum spacing between two scheduled runs of the same owner. A scheduled
/// run landing inside this window is skipped (recurring) or pushed back (a
/// one-shot follow-up), so runs never pile on top of each other.
pub const MIN_RUN_GAP_MS: i64 = 20 * 60_000;

/// Consecutive "no progress" reports before an owner counts as stalled.
pub const STALL_THRESHOLD: i64 = 3;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Owner {
    pub id: String,
    pub name: String,
    pub goal: String,
    pub home_dir: String,
    /// "onboarding" | "active" | "paused"
    pub status: String,
    /// "draft" | "ask" | "auto"
    pub autonomy: String,
    pub max_runs_per_day: i64,
    pub model: ModelChoice,
    pub backend: String,
    pub cli_model: String,
    pub cli_effort: String,
    pub created_at: i64,
    pub updated_at: i64,
    /// When the charter was first approved. None while still onboarding.
    pub activated_at: Option<i64>,
    pub last_run_at: Option<i64>,
    pub last_conversation_id: Option<String>,
    pub run_count: i64,
    pub stall_count: i64,
    pub last_report: Option<OwnerReport>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OwnerWorkspace {
    pub dir: String,
    #[serde(default)]
    pub role: String,
}

/// What the UI and CLI read: the owner plus derived state.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerView {
    #[serde(flatten)]
    pub owner: Owner,
    pub workspaces: Vec<OwnerWorkspace>,
    pub open_inbox: i64,
    pub next_run_at: Option<i64>,
    pub runs_today: i64,
    /// `stall_count` reached [`STALL_THRESHOLD`].
    pub stalled: bool,
}

/// End-of-run summary an owner files with `cetus rsi report`.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OwnerReport {
    pub summary: String,
    /// Did this run move the goal forward (shipped something, learned
    /// something measurable)? Consecutive `false` reports mark the owner
    /// stalled.
    #[serde(default = "default_true")]
    pub progressed: bool,
    #[serde(default)]
    pub metrics: BTreeMap<String, f64>,
    /// What the owner plans next.
    #[serde(default)]
    pub next: String,
    /// Set by the app when the report is filed.
    #[serde(default)]
    pub at: i64,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerInboxItem {
    pub id: String,
    pub owner_id: String,
    /// "question" | "approval" | "blocker" | "charter"
    pub kind: String,
    pub title: String,
    pub body: String,
    pub payload: Option<serde_json::Value>,
    /// "open" | "approved" | "rejected" | "answered" | "dismissed"
    pub status: String,
    pub response: Option<String>,
    pub conversation_id: Option<String>,
    pub created_at: i64,
    pub resolved_at: Option<i64>,
    pub delivered_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerRun {
    pub conversation_id: String,
    pub owner_id: String,
    /// "onboard" | "work" | "review" | "followup" | "monitor" | "message" | "inbox"
    pub kind: String,
    pub automation_id: Option<String>,
    pub started_at: i64,
    pub report: Option<OwnerReport>,
    /// Joined from the conversation row for display; None if it was deleted.
    #[serde(default)]
    pub title: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetricPoint {
    pub ts: i64,
    pub name: String,
    pub value: f64,
}

/// Create payload (UI dialog, `cetus rsi create`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerInput {
    pub name: String,
    pub goal: String,
    #[serde(default)]
    pub workspaces: Vec<OwnerWorkspace>,
    /// Empty → `~/Cetus/rsi/<slug>`.
    #[serde(default)]
    pub home_dir: Option<String>,
    #[serde(default = "default_autonomy")]
    pub autonomy: String,
    #[serde(default = "default_max_runs")]
    pub max_runs_per_day: i64,
    #[serde(default)]
    pub model: ModelChoice,
    #[serde(default = "crate::store::default_backend")]
    pub backend: String,
    #[serde(default)]
    pub cli_model: String,
    #[serde(default)]
    pub cli_effort: String,
    /// Skip the onboarding interview and start active (the caller already
    /// agreed the charter with the user, e.g. in chat).
    #[serde(default)]
    pub skip_onboarding: bool,
}

/// Partial update: every field optional.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerPatch {
    pub name: Option<String>,
    pub goal: Option<String>,
    pub autonomy: Option<String>,
    pub max_runs_per_day: Option<i64>,
    pub model: Option<ModelChoice>,
    pub backend: Option<String>,
    pub cli_model: Option<String>,
    pub cli_effort: Option<String>,
}

/// A schedule an owner asks for (charter proposal or `cetus rsi schedule
/// add`). Becomes an automation tagged with the owner's id.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnerScheduleInput {
    pub name: String,
    /// What this slot is for; handed to the run as its task note.
    #[serde(default, alias = "prompt")]
    pub note: String,
    /// "work" | "review" | "followup"
    #[serde(default = "default_kind")]
    pub kind: String,
    pub schedule: crate::automation::AutomationSchedule,
    /// Run in this linked repo instead of the owner's home.
    #[serde(default)]
    pub workspace_dir: Option<String>,
    /// Shell command that makes this a monitor: it runs in the home on the
    /// schedule, and a run starts only when it prints something new.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub check: Option<String>,
}

fn default_kind() -> String {
    "work".to_string()
}

pub fn default_autonomy() -> String {
    "auto".to_string()
}

pub fn default_max_runs() -> i64 {
    6
}

pub fn validate_autonomy(a: &str) -> Result<(), String> {
    match a {
        "draft" | "ask" | "auto" => Ok(()),
        other => Err(format!(
            "invalid autonomy {other:?} (expected draft | ask | auto)"
        )),
    }
}

pub fn validate_run_kind(k: &str) -> Result<(), String> {
    match k {
        "onboard" | "work" | "review" | "followup" | "monitor" | "message" | "inbox" => Ok(()),
        other => Err(format!(
            "invalid run kind {other:?} (expected work | review | followup)"
        )),
    }
}

// ---- home directory ------------------------------------------------------

/// `~/Cetus/rsi`, the default parent of owner homes.
pub fn owners_root() -> PathBuf {
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    home.join("Cetus").join("rsi")
}

/// A filesystem-safe slug for a home directory name. Keeps ASCII letters and
/// digits; anything else collapses to `-`. Falls back to "owner".
pub fn slugify(name: &str) -> String {
    let mut out = String::new();
    let mut dash = false;
    for c in name.trim().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase());
            dash = false;
        } else if !dash && !out.is_empty() {
            out.push('-');
            dash = true;
        }
    }
    let out = out.trim_matches('-').chars().take(48).collect::<String>();
    if out.is_empty() {
        "owner".to_string()
    } else {
        out
    }
}

/// First free `<root>/<slug>`, `<root>/<slug>-2`, …
pub fn unique_home(root: &Path, slug: &str) -> PathBuf {
    let first = root.join(slug);
    if !first.exists() {
        return first;
    }
    for n in 2.. {
        let p = root.join(format!("{slug}-{n}"));
        if !p.exists() {
            return p;
        }
    }
    unreachable!()
}

/// Lay down the memory files. Never overwrites: pointing an owner at an
/// existing folder keeps whatever is already there.
pub fn scaffold_home(home: &Path, name: &str, goal: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(home.join("journal"))?;
    std::fs::create_dir_all(home.join("scripts"))?;
    let files: [(&str, String); 8] = [
        (
            "README.md",
            format!(
                "# {name}\n\nThis folder is the home of a Cetus Owner: its memory lives in these \
                 files. Edit GOAL.md to change what it is responsible for; the owner reads \
                 everything here at the start of every run.\n"
            ),
        ),
        (
            "GOAL.md",
            format!(
                "# Goal\n\n{goal}\n\n## What good looks like\n\n_To be set during onboarding. If one number captures it, name that number under its own \
                 `## North-star metric` heading._\n\n\
                 ## Scope\n\n_What this owner is responsible for, and where (repos, sites, accounts)._\n\n\
                 ## Constraints\n\n_Budget, tone, platforms, things that need the human._\n\n\
                 ## Never do\n\n- Spam, fake engagement, or anything against a platform's rules.\n\
                 - Push to a default branch or publish publicly unless autonomy allows it.\n"
            ),
        ),
        (
            "PLAYBOOK.md",
            "# Playbook\n\nCurrent strategy, what works, what does not. Rewritten at each review.\n\n\
             ## Current focus\n\n## What works\n\n## What does not work\n\n## Open questions\n"
                .to_string(),
        ),
        (
            "METHOD.md",
            "# Method\n\nHow I work. Changed only at reviews, one rule at a time, and kept only if \
             it helps.\n\n## Rules\n\n\
             1. Finish what is started before starting something new.\n\
             2. Check that a change did what it was meant to do.\n\n\
             ## On trial\n\nNone.\n\n\
             ```\n- New rule:\n- Replaces:\n- Why:\n- Measure, and its value now:\n\
             - Started: YYYY-MM-DD\n- Check on: YYYY-MM-DD\n```\n\n\
             ## History\n\nWhat happened to each trial (kept, reverted, or extended) and the \
             evidence. Newest last.\n"
                .to_string(),
        ),
        (
            "BACKLOG.md",
            "# Backlog\n\nCandidate work, highest value first. Each run picks from the top.\n\n"
                .to_string(),
        ),
        (
            "EXPERIMENTS.md",
            "# Experiments\n\nA log of things I tried to find out if they work. Only for changes whose \
             result is uncertain and can be checked. One entry each:\n\n\
             ```\n## <short name> — <running | worked | did not work | unclear>\n\
             - What I tried, and why:\n- What I expect:\n- Started: YYYY-MM-DD\n\
             - Check on: YYYY-MM-DD\n- What happened:\n```\n"
                .to_string(),
        ),
        (
            "FEEDBACK.md",
            "# Feedback from the human\n\nStanding guidance. Newest at the bottom. Absorb it into \
             the playbook; never ignore it.\n"
                .to_string(),
        ),
        ("metrics.jsonl", String::new()),
    ];
    for (file, body) in files {
        let path = home.join(file);
        if !path.exists() {
            std::fs::write(path, body)?;
        }
    }
    Ok(())
}

/// Append a line to FEEDBACK.md (the human's standing guidance).
pub fn append_feedback(home: &Path, text: &str, at_ms: i64) -> std::io::Result<()> {
    use std::io::Write as _;
    let stamp = local_stamp(at_ms);
    let mut f = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(home.join("FEEDBACK.md"))?;
    writeln!(f, "\n- **{stamp}** — {}", text.trim().replace('\n', "\n  "))
}

/// Append metric points to metrics.jsonl.
pub fn append_metrics(home: &Path, points: &[MetricPoint]) -> std::io::Result<()> {
    use std::io::Write as _;
    if points.is_empty() {
        return Ok(());
    }
    let mut f = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(home.join("metrics.jsonl"))?;
    for p in points {
        writeln!(f, "{}", serde_json::to_string(p).unwrap_or_default())?;
    }
    Ok(())
}

/// Parse metrics.jsonl, skipping malformed lines (the agent may hand-edit it).
pub fn read_metrics(home: &Path) -> Vec<MetricPoint> {
    let Ok(text) = std::fs::read_to_string(home.join("metrics.jsonl")) else {
        return Vec::new();
    };
    text.lines()
        .filter_map(|l| serde_json::from_str::<MetricPoint>(l.trim()).ok())
        .collect()
}

fn local_stamp(ms: i64) -> String {
    use chrono::TimeZone as _;
    match chrono::Local.timestamp_millis_opt(ms) {
        chrono::LocalResult::Single(dt) | chrono::LocalResult::Ambiguous(dt, _) => {
            dt.format("%Y-%m-%d %H:%M").to_string()
        }
        chrono::LocalResult::None => ms.to_string(),
    }
}

/// Install (or refresh) the manual under the app data dir. Returns its path.
pub fn install_manual(app_data_dir: &Path) -> PathBuf {
    let dir = app_data_dir.join("owner");
    let path = dir.join("MANUAL.md");
    if std::fs::read_to_string(&path).ok().as_deref() != Some(MANUAL) {
        if let Err(e) = std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&path, MANUAL)) {
            tracing::warn!("owner: could not write manual {}: {e}", path.display());
        }
    }
    path
}

// ---- run prompt ----------------------------------------------------------

/// Everything the per-run prompt needs.
pub struct RunContext<'a> {
    pub owner: &'a Owner,
    pub workspaces: &'a [OwnerWorkspace],
    pub kind: &'a str,
    /// The schedule slot's note, if fired by a schedule.
    pub note: &'a str,
    /// A message the human sent with this run (Message owner / ad-hoc run).
    pub message: &'a str,
    /// Inbox items resolved since the last run, handed over exactly once.
    pub resolved: &'a [OwnerInboxItem],
    pub manual_path: &'a Path,
    pub cwd: &'a str,
}

/// The short prompt a run starts with. The manual carries the protocol; this
/// only says who you are, what kind of run this is, and what's new.
pub fn build_run_prompt(c: &RunContext<'_>) -> String {
    let o = c.owner;
    let mut s = String::new();
    s.push_str(&format!(
        "[Cetus RSI run] You are the agent of the RSI project \"{}\" (id {}). Run kind: {}. Run #{}.\n\n",
        o.name,
        o.id,
        c.kind,
        o.run_count + 1
    ));
    s.push_str(&format!(
        "FIRST read the RSI manual at {} and follow it exactly.\n\n",
        c.manual_path.display()
    ));
    s.push_str(&format!("Home (your memory): {}\n", o.home_dir));
    s.push_str(&format!("Working directory for this run: {}\n", c.cwd));
    s.push_str(&format!("Goal: {}\n", one_line(&o.goal)));
    s.push_str(&format!("Autonomy: {}\n", o.autonomy));
    if c.workspaces.is_empty() {
        s.push_str("Linked repos: none\n");
    } else {
        s.push_str("Linked repos:\n");
        for w in c.workspaces {
            if w.role.trim().is_empty() {
                s.push_str(&format!("- {}\n", w.dir));
            } else {
                s.push_str(&format!("- {} — {}\n", w.dir, one_line(&w.role)));
            }
        }
    }
    if !c.note.trim().is_empty() {
        s.push_str(&format!("\nThis slot's task note: {}\n", c.note.trim()));
    }
    if !c.message.trim().is_empty() {
        s.push_str(&format!(
            "\nMessage from the human (also appended to FEEDBACK.md):\n{}\n",
            c.message.trim()
        ));
    }
    if !c.resolved.is_empty() {
        s.push_str("\nInbox items the human resolved since your last run:\n");
        for it in c.resolved {
            let resp = it
                .response
                .as_deref()
                .filter(|r| !r.trim().is_empty())
                .map(|r| format!(" — \"{}\"", one_line(r)))
                .unwrap_or_default();
            s.push_str(&format!(
                "- [{}] {} → {}{}\n",
                it.kind, it.title, it.status, resp
            ));
        }
    }
    if c.kind == "onboard" {
        s.push_str(
            "\nThis is your onboarding run: the human is in this chat with you. Follow the \
             manual's Onboarding section, and finish by filing the charter with \
             `cetus rsi charter`.\n",
        );
    }
    s
}

fn one_line(s: &str) -> String {
    let t: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.chars().count() > 400 {
        let cut: String = t.chars().take(400).collect();
        format!("{cut}…")
    } else {
        t
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugify_keeps_ascii_and_collapses() {
        assert_eq!(slugify("SEO Growth!"), "seo-growth");
        assert_eq!(slugify("  小红书 运营 "), "owner");
        assert_eq!(slugify("ASO & Video 2"), "aso-video-2");
    }

    #[test]
    fn run_prompt_carries_identity_manual_and_handoffs() {
        let o = Owner {
            id: "own_1".into(),
            name: "SEO Growth".into(),
            goal: "Grow\nclicks".into(),
            home_dir: "/h".into(),
            status: "active".into(),
            autonomy: "ask".into(),
            max_runs_per_day: 6,
            model: Default::default(),
            backend: "pi".into(),
            cli_model: String::new(),
            cli_effort: String::new(),
            created_at: 0,
            updated_at: 0,
            activated_at: Some(1),
            last_run_at: None,
            last_conversation_id: None,
            run_count: 4,
            stall_count: 0,
            last_report: None,
        };
        let ws = vec![OwnerWorkspace {
            dir: "/repo".into(),
            role: "main site".into(),
        }];
        let resolved = vec![OwnerInboxItem {
            id: "i".into(),
            owner_id: "own_1".into(),
            kind: "approval".into(),
            title: "Merge PR #3".into(),
            body: String::new(),
            payload: None,
            status: "approved".into(),
            response: Some("ship it".into()),
            conversation_id: None,
            created_at: 0,
            resolved_at: Some(1),
            delivered_at: None,
        }];
        let p = build_run_prompt(&RunContext {
            owner: &o,
            workspaces: &ws,
            kind: "work",
            note: "check /pricing",
            message: "",
            resolved: &resolved,
            manual_path: Path::new("/m/MANUAL.md"),
            cwd: "/h",
        });
        assert!(p.contains("RSI project \"SEO Growth\" (id own_1)"));
        assert!(p.contains("Run #5"));
        assert!(p.contains("/m/MANUAL.md"));
        assert!(p.contains("Goal: Grow clicks"));
        assert!(p.contains("- /repo — main site"));
        assert!(p.contains("check /pricing"));
        assert!(p.contains("Merge PR #3 → approved — \"ship it\""));
        assert!(!p.contains("onboarding run"));
    }

    #[test]
    fn scaffold_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("cetus-owner-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("GOAL.md"), "mine").unwrap();
        scaffold_home(&dir, "x", "goal").unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.join("GOAL.md")).unwrap(),
            "mine"
        );
        for file in MEMORY_FILES {
            assert!(dir.join(file).exists(), "{file} not scaffolded");
        }
        assert!(dir.join("journal").is_dir());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn metrics_roundtrip_skips_garbage() {
        let dir = std::env::temp_dir().join(format!("cetus-owner-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        append_metrics(
            &dir,
            &[MetricPoint {
                ts: 1,
                name: "clicks".into(),
                value: 3.0,
            }],
        )
        .unwrap();
        std::fs::write(
            dir.join("metrics.jsonl"),
            format!(
                "{}not json\n",
                std::fs::read_to_string(dir.join("metrics.jsonl")).unwrap()
            ),
        )
        .unwrap();
        let m = read_metrics(&dir);
        assert_eq!(m.len(), 1);
        assert_eq!(m[0].name, "clicks");
        std::fs::remove_dir_all(&dir).ok();
    }
}
