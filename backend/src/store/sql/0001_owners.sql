-- Owners: long-running agents that own a goal end to end. Additive like the
-- other feature tables, so nothing here is tied to SCHEMA_VERSION.
--
-- Split of responsibility: what the APP must act on (status, schedules, the
-- inbox, run records) lives here; what the AGENT thinks with (goal, playbook,
-- journal, metrics) lives as files in the owner's home directory.

CREATE TABLE IF NOT EXISTS owners (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    home_dir TEXT NOT NULL,
    -- onboarding | active | paused
    status TEXT NOT NULL DEFAULT 'onboarding',
    -- draft | ask | auto
    autonomy TEXT NOT NULL DEFAULT 'ask',
    max_runs_per_day INTEGER NOT NULL DEFAULT 6,
    ds_model TEXT NOT NULL DEFAULT 'flash',
    reasoning TEXT NOT NULL DEFAULT 'think_high',
    backend TEXT NOT NULL DEFAULT 'pi',
    cli_model TEXT NOT NULL DEFAULT '',
    cli_effort TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    activated_at INTEGER,
    last_run_at INTEGER,
    last_conversation_id TEXT,
    run_count INTEGER NOT NULL DEFAULT 0,
    -- Consecutive reports that said "no progress"; drives the Stalled state.
    stall_count INTEGER NOT NULL DEFAULT 0,
    last_report_json TEXT
);

-- Many-to-many: an owner works across several repos, a repo can host several
-- owners.
CREATE TABLE IF NOT EXISTS owner_workspaces (
    owner_id TEXT NOT NULL,
    dir TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    PRIMARY KEY (owner_id, dir)
);

-- Things an owner needs from the human: questions, approvals, blockers, and
-- the onboarding charter. `delivered_at` marks when a resolved item's answer
-- was handed to a run, so each answer reaches the owner exactly once.
CREATE TABLE IF NOT EXISTS owner_inbox (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    -- question | approval | blocker | charter
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    payload_json TEXT,
    -- open | approved | rejected | answered | dismissed
    status TEXT NOT NULL DEFAULT 'open',
    response TEXT,
    conversation_id TEXT,
    created_at INTEGER NOT NULL,
    resolved_at INTEGER,
    delivered_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_owner_inbox_owner ON owner_inbox (owner_id, status);

-- One row per run (scheduled or ad hoc). Keyed by the conversation the run
-- minted, which is also how `cetus owner …` calls from inside a run resolve
-- which owner they belong to.
CREATE TABLE IF NOT EXISTS owner_runs (
    conversation_id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    -- onboard | work | review | followup | message | inbox
    kind TEXT NOT NULL,
    automation_id TEXT,
    started_at INTEGER NOT NULL,
    report_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_owner_runs_owner ON owner_runs (owner_id, started_at DESC);
