use super::*;
use serde_json::json;

fn temp_store() -> (Store, PathBuf) {
    let path = std::env::temp_dir().join(format!("cetus-store-test-{}.db", uuid::Uuid::new_v4()));
    (Store::open(&path).unwrap(), path)
}

fn search_conv(id: &str, title: &str, archived: bool) -> Conversation {
    Conversation {
        id: id.into(),
        title: title.into(),
        session_file: String::new(),
        workspace_dir: "/tmp".into(),
        created_at: 1,
        updated_at: 1,
        archived_at: if archived { Some(5) } else { None },
        unread_at: None,
        pinned_at: None,
        owner_id: None,
        side_of: None,
        source_automation_id: None,
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".into(),
        review_note: None,
        backend: "claude-code".into(),
        cli_model: String::new(),
        cli_effort: String::new(),
        run_state: "idle".to_string(),
    }
}

#[test]
fn conversation_search_trigram_like_fallback_and_archived_filter() {
    let (store, path) = temp_store();
    store
        .insert(&search_conv("a", "Active chat", false))
        .unwrap();
    store.insert(&search_conv("b", "Old thread", true)).unwrap();
    store
        .upsert_conversation_index("a", "Active chat", "we talked about useChatStore here", 1)
        .unwrap();
    store
        .upsert_conversation_index("b", "Old thread", "关于归档搜索的讨论 and Rust", 1)
        .unwrap();

    // Both stale rows were indexed; nothing left for the sweep.
    assert!(store.stale_index_conversations(10).unwrap().is_empty());

    // Trigram MATCH: substring of an identifier, case-insensitive.
    let hits = store
        .search_conversations_raw("chatstore", None, 10)
        .unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].0.id, "a");

    // Two-character CJK token → LIKE fallback.
    let hits = store.search_conversations_raw("归档", None, 10).unwrap();
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].0.id, "b");

    // Mixed long + short tokens, AND semantics.
    assert_eq!(
        store
            .search_conversations_raw("rust 归档", None, 10)
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        store
            .search_conversations_raw("rust 缺失", None, 10)
            .unwrap()
            .len(),
        0
    );

    // Archived filter.
    assert_eq!(
        store
            .search_conversations_raw("thread", Some(false), 10)
            .unwrap()
            .len(),
        0
    );
    assert_eq!(
        store
            .search_conversations_raw("thread", Some(true), 10)
            .unwrap()
            .len(),
        1
    );

    // Bumping updated_at makes the row stale again; deleting clears it.
    store.set_archived("a", true, 9).unwrap();
    let stale = store.stale_index_conversations(10).unwrap();
    assert_eq!(
        stale.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(),
        vec!["a"]
    );
    store.delete_all(&["b".into()]).unwrap();
    assert!(store
        .search_conversations_raw("thread", None, 10)
        .unwrap()
        .is_empty());
    std::fs::remove_file(path).ok();
}

#[test]
fn delete_all_takes_everything_of_the_listed_chats_only() {
    let (store, path) = temp_store();
    for id in ["a", "b", "keep"] {
        store.insert(&search_conv(id, id, true)).unwrap();
        store
            .upsert_conversation_index(id, id, "shared words", 1)
            .unwrap();
        store
            .append_cli_message(id, &json!({"role": "user", "content": id}), None, 1)
            .unwrap();
    }
    // Twice, with repeats and unknown ids: the scratch table must not linger.
    for ids in [vec!["a", "a", "gone"], vec!["b"], vec![]] {
        let ids: Vec<String> = ids.into_iter().map(String::from).collect();
        store.delete_all(&ids).unwrap();
    }
    let left = store.list(true).unwrap();
    assert_eq!(left.iter().map(|c| &c.id).collect::<Vec<_>>(), ["keep"]);
    let hits = store.search_conversations_raw("shared", None, 10).unwrap();
    assert_eq!(hits.len(), 1);
    assert!(store.list_cli_messages("a").unwrap().is_empty());
    assert_eq!(store.list_cli_messages("keep").unwrap().len(), 1);
    std::fs::remove_file(path).ok();
}

#[test]
fn pending_fork_holds_only_while_source_and_fork_are_untouched() {
    let (store, path) = temp_store();
    for id in ["src", "fork"] {
        store.insert(&search_conv(id, "", false)).unwrap();
    }
    let user = json!({"role":"user","content":[]});
    store.append_cli_message("src", &user, None, 1).unwrap();
    store.copy_cli_messages("src", "fork", None).unwrap();
    let fork = PendingFork {
        backend: "claude-code".into(),
        token: "sess".into(),
        source_id: "src".into(),
        source_last_row: store.list_cli_rows("src").unwrap()[0].0,
        copied_rows: 1,
    };
    store.set_pending_fork("fork", Some(&fork)).unwrap();
    let pending = |backend: &str| store.pending_fork("fork", backend).unwrap();

    assert_eq!(pending("claude-code"), Some(fork));
    assert_eq!(pending("codex"), None, "another runtime can't branch it");

    // The fork's own first turn uses it up; retrying that turn restores it.
    store.append_cli_message("fork", &user, None, 2).unwrap();
    assert_eq!(pending("claude-code"), None);
    let (row, _, _) = store.last_cli_user_message("fork").unwrap().unwrap();
    store.delete_cli_messages_from("fork", row).unwrap();
    assert!(pending("claude-code").is_some());

    // The source moved past the fork point.
    store.append_cli_message("src", &user, None, 3).unwrap();
    assert_eq!(pending("claude-code"), None);

    drop(store);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn cli_messages_round_trip_retry_and_fork_copy() {
    let (store, path) = temp_store();

    // Turn 1: user (no prior resume) + assistant.
    store
        .append_cli_message(
            "c1",
            &json!({"role":"user","content":[{"type":"text","text":"first"}]}),
            None,
            1,
        )
        .unwrap();
    store
        .append_cli_message("c1", &json!({"role":"assistant","content":[]}), None, 2)
        .unwrap();
    // Turn 2: user resumed from sess-1.
    store
        .append_cli_message(
            "c1",
            &json!({"role":"user","content":[{"type":"text","text":"second"}]}),
            Some("sess-1"),
            3,
        )
        .unwrap();
    store
        .append_cli_message("c1", &json!({"role":"assistant","content":[]}), None, 4)
        .unwrap();

    let msgs = store.list_cli_messages("c1").unwrap();
    assert_eq!(msgs.len(), 4);

    // Retry contract: last user row carries its pre-turn resume token, and
    // deleting from it drops the whole failed turn.
    let (row_id, msg, resume) = store.last_cli_user_message("c1").unwrap().unwrap();
    assert_eq!(msg["content"][0]["text"], json!("second"));
    assert_eq!(resume.as_deref(), Some("sess-1"));
    store.delete_cli_messages_from("c1", row_id).unwrap();
    assert_eq!(store.list_cli_messages("c1").unwrap().len(), 2);

    // Fork copy honors the row limit; full copy takes everything.
    store.copy_cli_messages("c1", "c2", Some(1)).unwrap();
    assert_eq!(store.list_cli_messages("c2").unwrap().len(), 1);
    store.copy_cli_messages("c1", "c3", None).unwrap();
    assert_eq!(store.list_cli_messages("c3").unwrap().len(), 2);

    store.delete_all(&["c1".into()]).unwrap();
    assert!(store.list_cli_messages("c1").unwrap().is_empty());

    drop(store);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn run_state_sweep_and_dismiss() {
    let (store, path) = temp_store();
    let conv = Conversation {
        id: "c1".into(),
        title: String::new(),
        session_file: String::new(),
        workspace_dir: "/tmp".into(),
        created_at: 1,
        updated_at: 1,
        archived_at: None,
        unread_at: None,
        pinned_at: None,
        owner_id: None,
        side_of: None,
        source_automation_id: None,
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".into(),
        review_note: None,
        backend: "claude-code".into(),
        cli_model: String::new(),
        cli_effort: String::new(),
        run_state: "idle".to_string(),
    };
    store.insert(&conv).unwrap();

    // The boot/exit sweep only touches rows caught mid-run.
    store.set_run_state("c1", "running").unwrap();
    assert_eq!(store.mark_running_interrupted().unwrap(), 1);
    assert_eq!(store.get("c1").unwrap().unwrap().run_state, "interrupted");
    assert_eq!(store.mark_running_interrupted().unwrap(), 0);

    // Dismiss clears an interruption, but never a live/aborted state.
    store.clear_interrupted("c1").unwrap();
    assert_eq!(store.get("c1").unwrap().unwrap().run_state, "idle");
    store.set_run_state("c1", "aborted").unwrap();
    store.clear_interrupted("c1").unwrap();
    assert_eq!(store.get("c1").unwrap().unwrap().run_state, "aborted");

    drop(store);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn auto_resume_claim_is_one_shot_per_interruption() {
    let (store, path) = temp_store();
    let conv = Conversation {
        id: "c1".into(),
        title: String::new(),
        session_file: String::new(),
        workspace_dir: "/tmp".into(),
        created_at: 1,
        updated_at: 1,
        archived_at: None,
        unread_at: None,
        pinned_at: None,
        owner_id: None,
        side_of: None,
        source_automation_id: None,
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".into(),
        review_note: None,
        backend: "claude-code".into(),
        cli_model: String::new(),
        cli_effort: String::new(),
        run_state: "idle".to_string(),
    };
    store.insert(&conv).unwrap();

    // Nothing to claim while the row isn't interrupted.
    assert!(!store.claim_auto_resume("c1").unwrap());

    // First interruption: the claim succeeds exactly once.
    store.set_run_state("c1", "running").unwrap();
    store.mark_running_interrupted().unwrap();
    assert!(store.claim_auto_resume("c1").unwrap());
    assert!(!store.claim_auto_resume("c1").unwrap());

    // The resumed run gets cut down again before settling → no second
    // automatic retry (banner territory).
    store.set_run_state("c1", "running").unwrap();
    store.mark_running_interrupted().unwrap();
    assert!(!store.claim_auto_resume("c1").unwrap());

    // A settled turn (idle) refunds the budget for the next incident…
    store.set_run_state("c1", "running").unwrap();
    store.set_run_state("c1", "idle").unwrap();
    store.set_run_state("c1", "running").unwrap();
    store.mark_running_interrupted().unwrap();
    assert!(store.claim_auto_resume("c1").unwrap());

    // …and so does dismissing the banner.
    store.set_run_state("c1", "running").unwrap();
    store.mark_running_interrupted().unwrap();
    store.clear_interrupted("c1").unwrap();
    store.set_run_state("c1", "running").unwrap();
    store.mark_running_interrupted().unwrap();
    assert!(store.claim_auto_resume("c1").unwrap());

    drop(store);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn switch_backend_stashes_and_restores_resume_tokens() {
    let (store, path) = temp_store();
    let conv = Conversation {
        id: "c1".into(),
        title: String::new(),
        session_file: String::new(),
        workspace_dir: "/tmp".into(),
        created_at: 1,
        updated_at: 1,
        archived_at: None,
        unread_at: None,
        pinned_at: None,
        owner_id: None,
        side_of: None,
        source_automation_id: None,
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".into(),
        review_note: None,
        backend: "codex".into(),
        cli_model: String::new(),
        cli_effort: String::new(),
        run_state: "idle".to_string(),
    };
    store.insert(&conv).unwrap();
    store.set_session_file("c1", "codex-thread-1").unwrap();

    // codex → claude: the codex token is stashed, claude starts blank.
    assert_eq!(
        store.switch_backend("c1", "claude-code", 2).unwrap(),
        Some("codex".to_string())
    );
    let c = store.get("c1").unwrap().unwrap();
    assert_eq!(c.backend, "claude-code");
    assert_eq!(c.session_file, "");

    // Claude runs a turn and persists its own token.
    store.set_session_file("c1", "claude-sess-1").unwrap();

    // claude → codex: claude's token is stashed, codex's restored.
    assert_eq!(
        store.switch_backend("c1", "codex", 3).unwrap(),
        Some("claude-code".to_string())
    );
    let c = store.get("c1").unwrap().unwrap();
    assert_eq!(c.session_file, "codex-thread-1");

    // Back again: claude's token round-trips too.
    store.switch_backend("c1", "claude-code", 4).unwrap();
    let c = store.get("c1").unwrap().unwrap();
    assert_eq!(c.session_file, "claude-sess-1");

    // ACP runtimes use the same per-runtime token map.
    store.switch_backend("c1", "opencode", 5).unwrap();
    assert_eq!(store.get("c1").unwrap().unwrap().session_file, "");
    store.set_session_file("c1", "opencode-session-1").unwrap();
    store.switch_backend("c1", "kimi", 6).unwrap();
    store.set_session_file("c1", "kimi-session-1").unwrap();
    store.switch_backend("c1", "opencode", 7).unwrap();
    assert_eq!(
        store.get("c1").unwrap().unwrap().session_file,
        "opencode-session-1"
    );

    // Same backend / missing conversation: no-op.
    assert_eq!(store.switch_backend("c1", "opencode", 8).unwrap(), None);
    assert_eq!(store.switch_backend("nope", "codex", 5).unwrap(), None);

    drop(store);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn unread_marker_persists_and_clears_on_archive() {
    let (store, path) = temp_store();
    let conv = Conversation {
        id: "c1".into(),
        title: String::new(),
        session_file: String::new(),
        workspace_dir: "/tmp".into(),
        created_at: 1,
        updated_at: 1,
        archived_at: None,
        unread_at: None,
        pinned_at: None,
        owner_id: None,
        side_of: None,
        source_automation_id: None,
        parallel_group_id: None,
        solution_index: None,
        review_state: "none".into(),
        review_note: None,
        backend: "claude-code".into(),
        cli_model: String::new(),
        cli_effort: String::new(),
        run_state: "idle".to_string(),
    };
    store.insert(&conv).unwrap();

    store.set_unread("c1", Some(42)).unwrap();
    let c = store.get("c1").unwrap().unwrap();
    assert_eq!(c.unread_at, Some(42));
    // Reading a chat is not activity: the sidebar order and the auto-archive
    // idle clock must not move.
    assert_eq!(c.updated_at, 1);

    store.set_unread("c1", None).unwrap();
    assert_eq!(store.get("c1").unwrap().unwrap().unread_at, None);

    // Archiving by hand dismisses the dot, so a restore comes back clean.
    store.set_unread("c1", Some(42)).unwrap();
    store.set_archived("c1", true, 99).unwrap();
    assert_eq!(store.get("c1").unwrap().unwrap().unread_at, None);

    drop(store);
    let _ = std::fs::remove_file(&path);
}

#[test]
fn rebase_workspace_dirs_moves_folder_and_subfolders_only() {
    let (store, path) = temp_store();
    for (id, dir) in [("a", "/w/foo"), ("b", "/w/foo/sub"), ("c", "/w/foobar")] {
        let mut c = search_conv(id, id, false);
        c.workspace_dir = dir.into();
        store.insert(&c).unwrap();
    }
    store.rebase_workspace_dirs("/w/foo", "/w/bar").unwrap();
    let dir = |id: &str| store.get(id).unwrap().unwrap().workspace_dir;
    assert_eq!(dir("a"), "/w/bar");
    assert_eq!(dir("b"), "/w/bar/sub");
    assert_eq!(dir("c"), "/w/foobar");
    assert_eq!(store.get("a").unwrap().unwrap().updated_at, 2);
    let _ = std::fs::remove_file(path);
}

#[test]
fn usage_daily_accumulates_and_rolls_up_today_and_week() {
    use crate::store::usage::UsageDelta;
    let (store, path) = temp_store();
    store
        .record_usage_delta_on_day(
            "2026-11-12",
            UsageDelta {
                scope: "custom:custom-openrouter",
                model: "gpt-4.1",
                input_tokens: 10_000,
                output_tokens: 2_000,
                cache_read_tokens: 30_000,
                cache_write_tokens: 0,
                cost_usd: 0.12,
            },
        )
        .unwrap();
    store
        .record_usage_delta_on_day(
            "2026-11-16",
            UsageDelta {
                scope: "custom:custom-openrouter",
                model: "gpt-4.1",
                input_tokens: 5_000,
                output_tokens: 1_000,
                cache_read_tokens: 15_000,
                cache_write_tokens: 0,
                cost_usd: 0.06,
            },
        )
        .unwrap();
    let rollup = store
        .query_usage_rollup_window("custom:custom-openrouter", "2026-11-16", "2026-11-10")
        .unwrap();
    assert_eq!(rollup.today_tokens, 21_000);
    assert_eq!(rollup.week_tokens, 63_000);
    assert!((rollup.today_cost_usd - 0.06).abs() < 1e-6);
    assert!((rollup.week_cost_usd - 0.18).abs() < 1e-6);
    assert_eq!(rollup.cache_hit_pct(), Some(75));
    assert_eq!(rollup.top_models.len(), 1);
    assert_eq!(rollup.top_models[0].model, "gpt-4.1");
    let _ = std::fs::remove_file(path);
}

fn sample_owner(id: &str, home: &str) -> crate::owner::Owner {
    crate::owner::Owner {
        id: id.into(),
        name: "SEO Growth".into(),
        goal: "Grow organic clicks".into(),
        home_dir: home.into(),
        status: "onboarding".into(),
        autonomy: "ask".into(),
        max_runs_per_day: 6,
        backend: "claude-code".into(),
        cli_model: String::new(),
        cli_effort: String::new(),
        created_at: 1,
        updated_at: 1,
        activated_at: None,
        last_run_at: None,
        last_conversation_id: None,
        run_count: 0,
        stall_count: 0,
        last_report: None,
    }
}

#[test]
fn owners_round_trip_runs_inbox_and_scoping() {
    use crate::owner::{OwnerInboxItem, OwnerReport, OwnerRun, OwnerWorkspace};
    let (store, path) = temp_store();
    store
        .insert_owner(&sample_owner("own_a", "/tmp/owner-a/"))
        .unwrap();
    store
        .insert_owner(&sample_owner("own_b", "/tmp/owner-b"))
        .unwrap();

    // Home lookup tolerates a trailing slash either side.
    assert!(store.is_owner_home("/tmp/owner-a"));
    assert!(store.is_owner_home("/tmp/owner-b/"));
    assert!(!store.is_owner_home("/tmp"));

    // Workspaces upsert by (owner, dir).
    let w = OwnerWorkspace {
        dir: "/repo/site".into(),
        role: "main".into(),
    };
    store.upsert_owner_workspace("own_a", &w, 1).unwrap();
    store
        .upsert_owner_workspace(
            "own_a",
            &OwnerWorkspace {
                role: "main site".into(),
                ..w.clone()
            },
            2,
        )
        .unwrap();
    let ws = store.list_owner_workspaces("own_a").unwrap();
    assert_eq!(ws.len(), 1);
    assert_eq!(ws[0].role, "main site");

    // A run maps its conversation to its owner — the basis of CLI scoping.
    store
        .insert_owner_run(&OwnerRun {
            conversation_id: "conv-1".into(),
            owner_id: "own_a".into(),
            kind: "work".into(),
            automation_id: None,
            started_at: 100,
            report: None,
            title: None,
        })
        .unwrap();
    assert_eq!(
        crate::owner_api::resolve_caller(&store, "conv-1", None).unwrap(),
        "own_a"
    );
    assert!(crate::owner_api::resolve_caller(&store, "conv-1", Some("own_b")).is_err());
    assert_eq!(
        crate::owner_api::resolve_caller(&store, "", Some("own_b")).unwrap(),
        "own_b"
    );
    assert!(crate::owner_api::resolve_caller(&store, "", None).is_err());
    assert_eq!(store.count_owner_runs_since("own_a", 50).unwrap(), 1);
    assert_eq!(store.count_owner_runs_since("own_a", 150).unwrap(), 0);

    // Inbox: open → resolved → delivered exactly once.
    let item = OwnerInboxItem {
        id: "inb_1".into(),
        owner_id: "own_a".into(),
        kind: "approval".into(),
        title: "Merge PR".into(),
        body: String::new(),
        payload: Some(json!({"x": 1})),
        status: "open".into(),
        response: None,
        conversation_id: Some("conv-1".into()),
        created_at: 10,
        resolved_at: None,
        delivered_at: None,
    };
    store.insert_owner_inbox(&item).unwrap();
    assert_eq!(store.count_open_owner_inbox("own_a").unwrap(), 1);
    assert!(store.undelivered_owner_inbox("own_a").unwrap().is_empty());
    assert_eq!(
        store
            .resolve_owner_inbox("inb_1", "approved", Some("go"), 20)
            .unwrap(),
        1
    );
    // Resolving twice is a no-op.
    assert_eq!(
        store
            .resolve_owner_inbox("inb_1", "rejected", None, 21)
            .unwrap(),
        0
    );
    let pending = store.undelivered_owner_inbox("own_a").unwrap();
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].response.as_deref(), Some("go"));
    assert_eq!(pending[0].payload, Some(json!({"x": 1})));
    store
        .mark_owner_inbox_delivered(&["inb_1".to_string()], 30)
        .unwrap();
    assert!(store.undelivered_owner_inbox("own_a").unwrap().is_empty());

    // Reports drive the stall counter.
    let mut r = OwnerReport {
        summary: "nothing moved".into(),
        progressed: false,
        ..Default::default()
    };
    store.set_owner_report("own_a", &r, 40).unwrap();
    store.set_owner_report("own_a", &r, 41).unwrap();
    assert_eq!(store.get_owner("own_a").unwrap().unwrap().stall_count, 2);
    r.progressed = true;
    store.set_owner_report("own_a", &r, 42).unwrap();
    store.set_owner_run_report("conv-1", &r).unwrap();
    let o = store.get_owner("own_a").unwrap().unwrap();
    assert_eq!(o.stall_count, 0);
    assert_eq!(o.last_report.unwrap().summary, "nothing moved");
    assert!(store.list_owner_runs("own_a", 10).unwrap()[0]
        .report
        .is_some());

    // Status: activated_at is set once and kept.
    store
        .set_owner_status("own_a", "active", Some(50), 50)
        .unwrap();
    store
        .set_owner_status("own_a", "paused", Some(60), 60)
        .unwrap();
    let o = store.get_owner("own_a").unwrap().unwrap();
    assert_eq!(o.status, "paused");
    assert_eq!(o.activated_at, Some(50));

    // Owner tag on automations round-trips and filters.
    let mut a = crate::automation::Automation {
        id: "auto-1".into(),
        name: "Daily work".into(),
        prompt: "note".into(),
        workspace_dir: "/tmp/owner-a".into(),
        schedule: crate::automation::AutomationSchedule::Daily {
            time: "09:00".into(),
            weekdays: vec![],
        },
        enabled: true,
        created_at: 1,
        updated_at: 1,
        next_run_at: Some(5),
        last_run_at: None,
        last_conversation_id: None,
        last_status: None,
        last_error: None,
        run_count: 0,
        backend: "claude-code".into(),
        cli_model: String::new(),
        cli_effort: String::new(),
        owner_id: Some("own_a".into()),
        run_kind: "work".into(),
        monitor: Some(crate::monitor::Monitor::new("scripts/ci.sh")),
    };
    store.insert_automation(&a).unwrap();
    a.id = "auto-2".into();
    a.owner_id = None;
    a.run_kind = String::new();
    a.monitor = None;
    store.insert_automation(&a).unwrap();
    let mine = store.list_owner_automations("own_a").unwrap();
    assert_eq!(mine.len(), 1);
    assert_eq!(mine[0].run_kind, "work");

    // A check's result is saved, but not over an edit made while it ran.
    let mut m = mine[0].monitor.clone().unwrap();
    m.woke("CI is red", 7);
    store.save_monitor("auto-1", &m).unwrap();
    let saved = |id: &str| store.get_automation(id).unwrap().unwrap().monitor;
    assert_eq!(saved("auto-1"), Some(m));
    let mut stale = crate::monitor::Monitor::new("scripts/old.sh");
    stale.woke("old", 8);
    store.save_monitor("auto-1", &stale).unwrap();
    assert_eq!(saved("auto-1").unwrap().command, "scripts/ci.sh");
    assert_eq!(saved("auto-2"), None);
    assert_eq!(
        store.get_automation("auto-2").unwrap().unwrap().owner_id,
        None
    );

    store.delete_owner("own_a").unwrap();
    assert!(store.get_owner("own_a").unwrap().is_none());
    assert!(store.list_owner_workspaces("own_a").unwrap().is_empty());
    assert!(store.list_owner_runs("own_a", 10).unwrap().is_empty());
    std::fs::remove_file(path).ok();
}

#[test]
fn retiring_the_builtin_agent_moves_its_chats_with_their_history() {
    let (store, path) = temp_store();
    let sessions = std::env::temp_dir().join(format!("cetus-sessions-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&sessions).unwrap();
    std::fs::write(
        sessions.join("a.jsonl"),
        concat!(
            r#"{"type":"session","id":"s"}"#,
            "\n",
            r#"{"type":"message","message":{"role":"user","content":"hi","timestamp":7}}"#,
            "\n",
            r#"{"type":"message","message":{"role":"assistant","content":[{"type":"text","text":"hello"}]}}"#,
            "\nnot json\n",
        ),
    )
    .unwrap();
    for (id, file) in [("a", "a.jsonl"), ("lost", "gone.jsonl"), ("empty", "")] {
        let mut conv = search_conv(id, id, false);
        conv.backend = "pi".into();
        store.insert(&conv).unwrap();
        store
            .conn
            .lock()
            .unwrap()
            .execute(
                "UPDATE conversations SET session_file = ?2 WHERE id = ?1",
                params![id, file],
            )
            .unwrap();
    }
    store.insert(&search_conv("other", "other", false)).unwrap();

    // Runs at every launch, so a second pass must change nothing.
    for runtime in ["codex", "opencode"] {
        store.retire_builtin_agent(&sessions, runtime).unwrap();
    }

    for id in ["a", "lost", "empty"] {
        assert_eq!(store.get(id).unwrap().unwrap().backend, "codex", "{id}");
    }
    assert_eq!(store.get("other").unwrap().unwrap().backend, "claude-code");
    let messages = store.list_cli_messages("a").unwrap();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0]["content"], "hi");
    assert_eq!(messages[1]["role"], "assistant");
    assert!(sessions.join("a.jsonl").exists());
    let _ = std::fs::remove_dir_all(sessions);
    let _ = std::fs::remove_file(path);
}

#[test]
fn side_chats_stay_out_of_lists_and_carry_history_when_promoted() {
    let (store, path) = temp_store();
    store.insert(&search_conv("main", "Main", false)).unwrap();
    let user = |text: &str| json!({"role":"user","content":[{"type":"text","text":text}]});
    store
        .append_cli_message("main", &user("before"), None, 10)
        .unwrap();
    store.insert_side_chat("side", "main", 20).unwrap();
    store.insert(&search_conv("side", "Aside", false)).unwrap();
    store
        .append_cli_message("side", &user("question"), None, 21)
        .unwrap();
    store
        .append_cli_message("main", &user("after"), None, 30)
        .unwrap();
    store
        .upsert_conversation_index("side", "Aside", "question", 1)
        .unwrap();

    let ids = |list: Vec<Conversation>| list.into_iter().map(|c| c.id).collect::<Vec<_>>();
    assert_eq!(ids(store.list(false).unwrap()), ["main"]);
    assert_eq!(ids(store.list_side_chats("main").unwrap()), ["side"]);
    let side = store.get("side").unwrap().unwrap();
    assert_eq!(side.side_of.as_deref(), Some("main"));
    let search = || {
        store
            .search_conversations_raw("question", None, 10)
            .unwrap()
    };
    assert!(search().is_empty());

    store.promote_side_chat("side").unwrap();
    assert!(store.get("side").unwrap().unwrap().side_of.is_none());
    assert!(store.list_side_chats("main").unwrap().is_empty());
    assert_eq!(store.list(false).unwrap().len(), 2);
    assert_eq!(search().len(), 1);
    let texts: Vec<String> = store
        .list_cli_messages("side")
        .unwrap()
        .iter()
        .map(|m| m["content"][0]["text"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(texts, ["before", "question"]);
    drop(store);
    let _ = std::fs::remove_file(path);
}
