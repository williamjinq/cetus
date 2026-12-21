use super::*;

#[test]
fn acp_updates_translate_text_tools_and_commands() {
    for backend in [
        CliBackend::OpenCode,
        CliBackend::Grok,
        CliBackend::Kimi,
        CliBackend::Antigravity,
        CliBackend::Dsh,
    ] {
        let mut tr = EventTranslator::new(backend);
        let mut events = tr.start();
        events.extend(tr.on_acp_update(&json!({
            "sessionUpdate": "agent_thought_chunk",
            "content": { "type": "text", "text": "checking" }
        })));
        events.extend(tr.on_acp_update(&json!({
            "sessionUpdate": "agent_message_chunk",
            "content": { "type": "text", "text": "hello" }
        })));
        events.extend(tr.on_acp_update(&json!({
            "sessionUpdate": "tool_call",
            "toolCallId": "tool-1",
            "title": "Read file",
            "kind": "read",
            "status": "in_progress",
            "rawInput": { "path": "README.md" }
        })));
        events.extend(tr.on_acp_update(&json!({
            "sessionUpdate": "tool_call_update",
            "toolCallId": "tool-1",
            "status": "completed",
            "rawOutput": "contents"
        })));
        events.extend(tr.on_acp_update(&json!({
            "sessionUpdate": "available_commands_update",
            "availableCommands": [{
                "name": "review",
                "description": "Review changes",
                "input": "[path]"
            }]
        })));
        events.extend(tr.finish(None));

        let event_types = types(&events);
        assert!(event_types.contains(&"message_update:thinking_delta".to_string()));
        assert!(event_types.contains(&"message_update:text_delta".to_string()));
        assert!(event_types.contains(&"message_update:toolcall_end".to_string()));
        assert!(event_types.contains(&"tool_execution_start".to_string()));
        assert!(event_types.contains(&"tool_execution_end".to_string()));
        assert!(event_types.contains(&"cli_commands".to_string()));
        assert_eq!(
            event_types.last().map(String::as_str),
            Some("agent_settled")
        );
        let messages = tr.take_messages();
        assert!(messages
            .iter()
            .any(|message| message.to_string().contains("hello")));
        assert!(messages
            .iter()
            .any(|message| message.to_string().contains("contents")));
    }
}

#[test]
fn acp_permission_always_prefers_the_standing_grant() {
    let params = json!({ "options": [
        { "optionId": "once", "kind": "allow_once" },
        { "optionId": "always", "kind": "allow_always" },
        { "optionId": "no", "kind": "reject_once" },
    ]});
    assert_eq!(
        acp_permission_answer_response(&params, AcpPermissionAnswer::AllowAlways)["outcome"]
            ["optionId"],
        json!("always")
    );
    // No standing grant on offer: fall back to a one-time allow, never a reject.
    let once_only = json!({ "options": [
        { "optionId": "once", "kind": "allow_once" },
        { "optionId": "no", "kind": "reject_once" },
    ]});
    assert_eq!(
        acp_permission_answer_response(&once_only, AcpPermissionAnswer::AllowAlways)["outcome"]
            ["optionId"],
        json!("once")
    );
}

#[test]
fn acp_permission_never_upgrades_a_deny_into_an_allow() {
    let params = json!({ "options": [
        { "optionId": "always", "kind": "allow_always" },
        { "optionId": "once", "kind": "allow_once" },
        { "optionId": "no", "kind": "reject_once" },
    ]});
    // Once-scoped wins, so one Allow never becomes a standing grant.
    assert_eq!(
        acp_permission_response(&params, true)["outcome"]["optionId"],
        json!("once")
    );
    assert_eq!(
        acp_permission_response(&params, false)["outcome"]["optionId"],
        json!("no")
    );

    // An agent offering nothing to reject with must not have the first
    // (allowing) option picked on its behalf.
    let allow_only = json!({ "options": [{ "optionId": "yes", "kind": "allow_once" }] });
    assert_eq!(
        acp_permission_response(&allow_only, false),
        json!({ "outcome": { "outcome": "cancelled" } })
    );
    let unknown_kinds = json!({ "options": [{ "optionId": "weird", "kind": "proceed" }] });
    assert_eq!(
        acp_permission_response(&unknown_kinds, false),
        json!({ "outcome": { "outcome": "cancelled" } })
    );
    assert_eq!(
        acp_permission_response(&json!({}), true),
        json!({ "outcome": { "outcome": "cancelled" } })
    );
}

#[test]
fn acp_stop_reasons_surface_only_when_abnormal() {
    let reason = |value: &str| acp_stop_reason_error(&json!({ "result": { "stopReason": value } }));
    assert_eq!(reason("end_turn"), None);
    assert_eq!(reason("cancelled"), None);
    assert!(reason("refusal").unwrap().contains("declined"));
    assert!(reason("max_tokens").unwrap().contains("token limit"));
    assert!(reason("something_new").unwrap().contains("something_new"));
    assert_eq!(acp_stop_reason_error(&json!({ "result": {} })), None);
}

#[test]
fn acp_command_hints_read_the_object_form() {
    let event = acp_commands_event(&json!({
        "availableCommands": [
            { "name": "review", "description": "Review", "input": { "hint": "[path]" } },
            { "name": "plain" },
        ]
    }));
    assert_eq!(event["commands"][0]["argumentHint"], json!("[path]"));
    assert_eq!(event["commands"][0]["description"], json!("Review"));
    assert_eq!(event["commands"][1]["argumentHint"], json!(""));
}

#[test]
fn native_acp_runtime_descriptors_are_stable() {
    assert_eq!(CliBackend::from_id("opencode"), Some(CliBackend::OpenCode));
    assert_eq!(CliBackend::OpenCode.default_bin(), "opencode");
    assert_eq!(CliBackend::OpenCode.acp_args(), ["acp"]);
    assert_eq!(CliBackend::from_id("grok"), Some(CliBackend::Grok));
    assert_eq!(CliBackend::Grok.acp_args(), ["agent", "stdio"]);
    assert_eq!(CliBackend::from_id("kimi"), Some(CliBackend::Kimi));
    assert_eq!(CliBackend::Kimi.acp_args(), ["acp"]);
    assert_eq!(
        CliBackend::from_id("antigravity"),
        Some(CliBackend::Antigravity)
    );
    assert_eq!(CliBackend::from_id("agy"), Some(CliBackend::Antigravity));
    assert_eq!(CliBackend::Antigravity.default_bin(), "agy");
    assert_eq!(CliBackend::Antigravity.acp_args(), ["acp"]);
}

#[cfg(unix)]
#[tokio::test]
async fn acp_session_end_to_end_with_permission_and_tool_updates() {
    use std::os::unix::fs::PermissionsExt;

    let dir = std::env::temp_dir().join(format!(
        "cetus-acp-e2e-{}-{}",
        std::process::id(),
        ARTIFACT_SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("fake-acp.py");
    std::fs::write(
        &script,
        r#"#!/usr/bin/env python3
import json, sys, os
prompt_id = None
tuning = []
for raw in sys.stdin:
    msg = json.loads(raw)
    method = msg.get("method")
    if method == "initialize":
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{
            "protocolVersion":1,
            "agentCapabilities":{"loadSession":True}
        }}), flush=True)
    elif method in ("authenticate", "session/set_model"):
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{}}), flush=True)
    elif method == "session/set_config_option":
        tuning.append((msg["params"]["configId"], msg["params"]["value"]))
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{"configOptions":[{
            "id":"effort","options":[{"value":"low"}]
        }]}}), flush=True)
    elif method == "session/new":
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{
            "sessionId":"fake-session"
        }}), flush=True)
    elif method == "session/prompt":
        if os.environ.get("EXPECT_TUNING"):
            assert tuning == [("model", "company/carbon"), ("effort", "low")], tuning
        prompt_id = msg["id"]
        sid = msg["params"]["sessionId"]
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{
            "sessionId":sid,
            "update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"ACP "}}
        }}), flush=True)
        print(json.dumps({"jsonrpc":"2.0","id":90,"method":"session/request_permission","params":{
            "sessionId":sid,
            "toolCall":{"toolCallId":"tool-1","title":"Run check","kind":"execute"},
            "options":[
                {"optionId":"allow-once","name":"Allow","kind":"allow_once"},
                {"optionId":"reject-once","name":"Reject","kind":"reject_once"}
            ]
        }}), flush=True)
    elif msg.get("id") == 90:
        sid = "fake-session"
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{
            "sessionId":sid,
            "update":{"sessionUpdate":"tool_call","toolCallId":"tool-1","title":"Run check",
                      "kind":"execute","status":"completed","rawInput":{"command":"true"},
                      "rawOutput":"ok"}
        }}), flush=True)
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{
            "sessionId":sid,
            "update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"works"}}
        }}), flush=True)
        print(json.dumps({"jsonrpc":"2.0","id":prompt_id,"result":{"stopReason":"end_turn"}}), flush=True)
"#,
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();

    for backend in [
        CliBackend::OpenCode,
        CliBackend::Grok,
        CliBackend::Kimi,
        CliBackend::Antigravity,
    ] {
        let sink = Arc::new(TestSink(std::sync::Mutex::new(Vec::new())));
        let session = spawn_acp_session(
            backend,
            &script.to_string_lossy(),
            &dir,
            Some(dir.join("artifacts")),
            Some(format!("conv-{}", backend.as_str())),
            if backend == CliBackend::OpenCode {
                vec![("EXPECT_TUNING".into(), "1".into())]
            } else {
                Vec::new()
            },
            CliRunOpts {
                model: (backend == CliBackend::OpenCode).then(|| "company/carbon".into()),
                effort: (backend == CliBackend::OpenCode).then(|| "low".into()),
                bypass_approvals: false,
                ..Default::default()
            },
        )
        .unwrap();
        let outcome_rx = session
            .start_turn(
                "test".into(),
                Vec::new(),
                sink.clone() as Arc<dyn EventSink>,
            )
            .unwrap();
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                if sink
                    .0
                    .lock()
                    .unwrap()
                    .iter()
                    .any(|event| event["type"] == "cli_control_request")
                {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("ACP permission request did not arrive");
        session.respond_permission(json!(90), true).unwrap();
        let outcome = tokio::time::timeout(Duration::from_secs(10), outcome_rx)
            .await
            .expect("ACP turn timed out")
            .expect("ACP outcome channel closed");
        session.shutdown();

        assert_eq!(outcome.resume_id.as_deref(), Some("fake-session"));
        assert!(outcome.streamed);
        let messages = serde_json::to_string(&outcome.messages).unwrap();
        assert!(
            messages.contains("ACP ") && messages.contains("works"),
            "{}: {messages}",
            backend.as_str()
        );
        assert!(
            messages.contains("\"ok\""),
            "{}: {messages}",
            backend.as_str()
        );
        let events = sink.0.lock().unwrap();
        let event_types = types(&events);
        assert!(event_types.contains(&"cli_control_request".to_string()));
        assert!(event_types.contains(&"tool_execution_end".to_string()));
        assert_eq!(
            event_types.last().map(String::as_str),
            Some("agent_settled")
        );
    }
    let _ = std::fs::remove_dir_all(dir);
}

/// An agent that can't `session/load` starts an empty session, so the host's
/// cold-start preamble has to ride the first prompt or the conversation
/// silently loses its context. Also covers the two things an agent does
/// before any turn exists: announcing its commands, and (badly behaved)
/// asking for permission.
#[cfg(unix)]
#[tokio::test]
async fn acp_cold_start_replays_context_commands_and_cancels_orphan_requests() {
    use std::os::unix::fs::PermissionsExt;

    let dir = std::env::temp_dir().join(format!(
        "cetus-acp-cold-{}-{}",
        std::process::id(),
        ARTIFACT_SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("fake-acp-cold.py");
    std::fs::write(
        &script,
        r#"#!/usr/bin/env python3
import json, sys
orphan = "unanswered"
for raw in sys.stdin:
    msg = json.loads(raw)
    method = msg.get("method")
    if method == "initialize":
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{
            "protocolVersion":1,
            "agentCapabilities":{"loadSession":False}
        }}), flush=True)
        # Reverse request before any turn exists — must not wedge the handshake.
        print(json.dumps({"jsonrpc":"2.0","id":91,"method":"session/request_permission","params":{
            "sessionId":"fresh-session",
            "toolCall":{"toolCallId":"t0","title":"Early"},
            "options":[{"optionId":"allow-once","kind":"allow_once"}]
        }}), flush=True)
    elif method in ("authenticate", "session/set_model"):
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{}}), flush=True)
    elif method == "session/new":
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{
            "sessionId":"fresh-session"
        }}), flush=True)
        # Commands are announced here, long before the first turn's sink exists.
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{
            "sessionId":"fresh-session",
            "update":{"sessionUpdate":"available_commands_update","availableCommands":[
                {"name":"review","description":"Review","input":{"hint":"[path]"}}
            ]}
        }}), flush=True)
    elif msg.get("id") == 91:
        orphan = json.dumps(msg.get("result") or msg.get("error"))
    elif method == "session/prompt":
        text = msg["params"]["prompt"][0]["text"]
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{
            "sessionId":"fresh-session",
            "update":{"sessionUpdate":"agent_message_chunk",
                      "content":{"type":"text","text":"saw:" + text + "|orphan:" + orphan}}
        }}), flush=True)
        print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":{"stopReason":"end_turn"}}), flush=True)
"#,
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();

    let sink = Arc::new(TestSink(std::sync::Mutex::new(Vec::new())));
    let session = spawn_acp_session(
        CliBackend::OpenCode,
        &script.to_string_lossy(),
        &dir,
        None,
        Some("conv-cold".into()),
        Vec::new(),
        CliRunOpts {
            bypass_approvals: true,
            // A token left over from a process that no longer exists.
            resume: Some("stale-session".into()),
            cold_start_preamble: Some("HANDOFF_MARKER".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let outcome_rx = session
        .start_turn("hi".into(), Vec::new(), sink.clone() as Arc<dyn EventSink>)
        .unwrap();
    let outcome = tokio::time::timeout(Duration::from_secs(10), outcome_rx)
        .await
        .expect("ACP cold-start turn timed out")
        .expect("ACP outcome channel closed");
    session.shutdown();

    // A fresh session id replaces the stale one...
    assert_eq!(outcome.resume_id.as_deref(), Some("fresh-session"));
    let messages = serde_json::to_string(&outcome.messages).unwrap();
    // ...and the context handoff went with the first prompt.
    assert!(messages.contains("HANDOFF_MARKER"), "{messages}");
    // The pre-turn permission request was answered, not dropped.
    assert!(messages.contains("cancelled"), "{messages}");

    let events = sink.0.lock().unwrap();
    let commands = events
        .iter()
        .find(|event| event["type"] == "cli_commands")
        .expect("commands announced before the turn should replay into it");
    assert_eq!(commands["commands"][0]["name"], json!("review"));
    assert_eq!(commands["commands"][0]["argumentHint"], json!("[path]"));
    drop(events);
    let _ = std::fs::remove_dir_all(dir);
}

/// Real native-ACP smoke test. Run manually with:
/// `cargo test -p cetus-bridge live_opencode_acp_smoke -- --ignored --nocapture`.
#[tokio::test]
#[ignore]
async fn live_opencode_acp_smoke() {
    let dir = std::env::temp_dir().join("cetus-live-opencode-acp");
    std::fs::create_dir_all(&dir).unwrap();
    let sink = Arc::new(TestSink(std::sync::Mutex::new(Vec::new())));
    let session = match spawn_acp_session(
        CliBackend::OpenCode,
        "opencode",
        &dir,
        Some(dir.join("artifacts")),
        Some("live-opencode".into()),
        std::env::vars().collect(),
        CliRunOpts {
            bypass_approvals: true,
            model: std::env::var("CETUS_TEST_OPENCODE_MODEL").ok(),
            effort: std::env::var("CETUS_TEST_OPENCODE_EFFORT").ok(),
            ..Default::default()
        },
    ) {
        Ok(session) => session,
        Err(error) => {
            eprintln!("opencode unavailable; skipping: {error}");
            return;
        }
    };
    let outcome = tokio::time::timeout(
        Duration::from_secs(180),
        session
            .start_turn(
                "Reply with exactly CETUS_ACP_OK. Do not use tools.".into(),
                Vec::new(),
                sink.clone() as Arc<dyn EventSink>,
            )
            .unwrap(),
    )
    .await
    .expect("live OpenCode ACP turn timed out")
    .expect("live OpenCode outcome channel closed");
    session.shutdown();
    let messages = serde_json::to_string(&outcome.messages).unwrap();
    eprintln!("OpenCode ACP messages: {messages}");
    assert!(messages.contains("CETUS_ACP_OK"), "{messages}");
}

/// Uses the locally configured Antigravity account. Explicitly opt in: sends
/// two tiny prompts to verify streaming, model selection and context retention.
#[tokio::test]
#[ignore]
async fn live_antigravity_acp_smoke() {
    let catalog = super::super::probe_antigravity_catalog().await.unwrap();
    let model = catalog["cetusModels"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| {
            m["efforts"]
                .as_array()
                .is_some_and(|levels| levels.iter().any(|v| v == "low"))
        })
        .unwrap();
    let model = model["id"].as_str().unwrap();
    let dir = std::env::temp_dir().join("cetus-live-antigravity-acp");
    std::fs::create_dir_all(&dir).unwrap();
    let sink = Arc::new(TestSink(std::sync::Mutex::new(Vec::new())));
    let session = spawn_acp_session(
        CliBackend::Antigravity,
        "agy",
        &dir,
        None,
        Some("live-antigravity".into()),
        Vec::new(),
        CliRunOpts {
            model: Some(model.into()),
            effort: Some("low".into()),
            ..Default::default()
        },
    )
    .unwrap();
    for prompt in [
        "Remember the marker CETUS_ACP_OK. Reply with exactly that marker. Do not use tools.",
        "Reply with exactly the marker from my previous message. Do not use tools.",
    ] {
        let outcome = tokio::time::timeout(
            Duration::from_secs(60),
            session
                .start_turn(
                    prompt.into(),
                    Vec::new(),
                    sink.clone() as Arc<dyn EventSink>,
                )
                .unwrap(),
        )
        .await
        .expect("Antigravity timeout")
        .unwrap();
        assert!(outcome.error.is_none(), "{:?}", outcome.error);
        let messages = serde_json::to_string(&outcome.messages).unwrap();
        assert!(messages.contains("CETUS_ACP_OK"), "{messages}");
        assert!(outcome.resume_id.is_some());
    }
    session.shutdown();
}

#[test]
fn antigravity_legacy_selection_preserves_explicit_effort_and_model_ids() {
    use super::super::acp_session::antigravity_selection;
    let state = json!({ "configOptions": [{ "id": "model", "options": [
        { "value": "gemini-carbon", "name": "Carbon" },
        { "value": "gemini-legacy-low-thinking", "name": "Legacy (Low)" }
    ] }], "models": { "availableModels": [
        { "modelId": "gemini-legacy-low", "name": "Legacy (Low)" }
    ] } });
    assert_eq!(
        antigravity_selection(&state, Some("gemini-carbon-high"), None),
        (Some("gemini-carbon".into()), Some("high".into()))
    );
    assert_eq!(
        antigravity_selection(&state, Some("gemini-carbon-high"), Some("low")),
        (Some("gemini-carbon".into()), Some("low".into()))
    );
    assert_eq!(
        antigravity_selection(&state, Some("gemini-legacy-low"), None),
        (Some("gemini-legacy-low-thinking".into()), None)
    );
    assert_eq!(
        antigravity_selection(&state, Some("unknown-high"), None),
        (Some("unknown-high".into()), None)
    );
}

#[tokio::test]
#[ignore]
async fn live_opencode_catalog() {
    let catalog = tokio::time::timeout(Duration::from_secs(30), probe_opencode_catalog())
        .await
        .unwrap()
        .unwrap();
    let models = catalog["cetusModels"].as_array().unwrap();
    assert!(!models.is_empty());
    if let Ok(model) = std::env::var("CETUS_TEST_OPENCODE_MODEL") {
        let row = models
            .iter()
            .find(|row| row["id"] == model)
            .expect("configured model missing");
        if let Ok(effort) = std::env::var("CETUS_TEST_OPENCODE_EFFORT") {
            assert!(row["efforts"].as_array().unwrap().contains(&json!(effort)));
        }
    }
    eprintln!("OpenCode catalog: {} models", models.len());
}

#[test]
fn acp_usage_update_emits_context_and_session_cost_without_opening_bubble() {
    let mut tr = EventTranslator::new(CliBackend::OpenCode);
    let ev = tr.on_acp_update(&json!({
        "sessionUpdate": "usage_update",
        "used": 48_200,
        "size": 200_000,
        "cost": { "amount": 0.42, "currency": "USD" }
    }));
    assert!(!tr.opened);
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0]["type"], json!("cli_context_usage"));
    assert_eq!(ev[0]["backend"], json!("opencode"));
    assert_eq!(ev[0]["usedTokens"], json!(48_200));
    assert_eq!(ev[0]["contextWindow"], json!(200_000));
    assert_eq!(ev[0]["sessionCostUsd"], json!(0.42));
}

/// Pre-session slash catalog of each installed ACP runtime. Run manually with:
/// `cargo test -p cetus-bridge live_acp_command_probe -- --ignored --nocapture`.
#[tokio::test]
#[ignore]
async fn live_acp_command_probe() {
    let dir = std::env::temp_dir();
    for backend in [CliBackend::OpenCode, CliBackend::Grok, CliBackend::Kimi] {
        match super::super::probe_acp_commands(backend, &dir).await {
            Ok(commands) => {
                let names: Vec<_> = commands.iter().filter_map(|c| c["name"].as_str()).collect();
                eprintln!(
                    "{}: {} commands: {}",
                    backend.as_str(),
                    names.len(),
                    names.join(", ")
                );
                assert!(
                    !names.is_empty(),
                    "{} announced an empty catalog",
                    backend.as_str()
                );
            }
            Err(error) => eprintln!("{} unavailable; skipping: {error}", backend.as_str()),
        }
    }
}

/// Native ACP never sends request_permission for these task-tool sessions.
/// The parent turn only finishes when both child requests reach the HTTP API.
#[tokio::test]
async fn opencode_child_permissions_are_scoped_to_the_active_tree() {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!("cetus-child-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&dir).unwrap();
    let script = dir.join("acp.py");
    std::fs::write(&script, r#"#!/usr/bin/env python3
import base64, json, os, sys, threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlsplit, parse_qs
parents = {"child": "root", "nested": "child", "unrelated": None}
pending = {key: key for key in ["root", *parents]}
answers = {}
prompt_ids = []
class Server(BaseHTTPRequestHandler):
    def send_json(self, data):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(json.dumps(data).encode())
    def path_only(self):
        secret = "opencode:" + os.environ["OPENCODE_SERVER_PASSWORD"]
        assert self.headers["Authorization"] == "Basic " + base64.b64encode(secret.encode()).decode()
        url = urlsplit(self.path)
        assert os.path.samefile(parse_qs(url.query)["directory"][0], os.getcwd())
        return url.path
    def do_GET(self):
        path = self.path_only()
        if path == "/permission":
            self.send_json([{"id": k, "sessionID": k, "permission": "external_directory",
                             "patterns": ["/tmp/"+k+"/*"]} for k in list(pending)])
        else:
            self.send_json({"parentID": parents[path.split("/")[-1]]})
    def do_POST(self):
        key = self.path_only().split("/")[2]
        assert key in ("child", "nested")
        answers[key] = json.loads(self.rfile.read(int(self.headers["Content-Length"])))["reply"]
        pending.pop(key)
        self.send_json(True)
        if len(answers) == 2:
            expected = {"child":"once", "nested":"once" if os.environ["BYPASS"]=="1" else "reject"}
            assert answers == expected
            assert len(prompt_ids) == (1 if os.environ["BYPASS"] == "1" else 3)
            for id in reversed(prompt_ids):
                respond(id, {"stopReason":"end_turn"})
def respond(id, result):
    print(json.dumps({"jsonrpc":"2.0","id":id,"result":result}), flush=True)
server = HTTPServer(("127.0.0.1", int(sys.argv[sys.argv.index("--port")+1])), Server)
threading.Thread(target=server.serve_forever, daemon=True).start()
for raw in sys.stdin:
    msg = json.loads(raw)
    if msg["method"] == "initialize":
        respond(msg["id"], {"protocolVersion":1})
    elif msg["method"] == "session/new":
        respond(msg["id"], {"sessionId":"root"})
    elif msg["method"] == "session/prompt":
        prompt_ids.append(msg["id"])
        if len(prompt_ids) > 1:
            assert msg["params"]["sessionId"] == "root"
            assert msg["params"]["prompt"][0]["text"] == "status " + str(len(prompt_ids))
    elif msg["method"] == "session/cancel":
        sys.exit("steering cancelled the child tasks")
    else:
        respond(msg["id"], {})
"#).unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
    for bypass in [false, true] {
        let sink = Arc::new(TestSink(std::sync::Mutex::new(Vec::new())));
        let session = spawn_acp_session(
            CliBackend::OpenCode,
            script.to_str().unwrap(),
            &dir,
            None,
            None,
            vec![("BYPASS".into(), u8::from(bypass).to_string())],
            CliRunOpts {
                bypass_approvals: bypass,
                ..Default::default()
            },
        )
        .unwrap();
        let turn = session
            .start_turn("test".into(), vec![], sink.clone())
            .unwrap();
        tokio::time::timeout(Duration::from_secs(10), async {
            if !bypass {
                loop {
                    let cards: Vec<_> = sink
                        .0
                        .lock()
                        .unwrap()
                        .iter()
                        .filter(|e| e["type"] == "cli_control_request")
                        .cloned()
                        .collect();
                    if cards.len() == 2 {
                        for index in 2..=3 {
                            let prompt = format!("status {index}");
                            let row =
                                json!({"role":"user","content":[{"type":"text","text":prompt}]});
                            assert!(session.try_steer(prompt, vec![], row).unwrap());
                        }
                        for card in cards {
                            let path = &card["input"]["rawInput"]["patterns"][0];
                            assert!(path == "/tmp/child/*" || path == "/tmp/nested/*");
                            session
                                .respond_permission(
                                    card["requestId"].clone(),
                                    path == "/tmp/child/*",
                                )
                                .unwrap();
                        }
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(20)).await;
                }
            }
            let outcome = turn.await.unwrap();
            assert!(outcome.error.is_none() && !outcome.aborted);
            if !bypass {
                let rows: Vec<_> = outcome
                    .messages
                    .iter()
                    .filter(|m| m["role"] == "user")
                    .map(|m| m["content"][0]["text"].as_str().unwrap())
                    .collect();
                assert_eq!(rows, ["status 2", "status 3"]);
            }
        })
        .await
        .expect("OpenCode parent stayed blocked");
        assert_eq!(
            sink.0
                .lock()
                .unwrap()
                .iter()
                .filter(|e| e["type"] == "cli_control_request")
                .count(),
            if bypass { 0 } else { 2 }
        );
        session.shutdown();
    }
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn acp_tool_kinds_map_to_cetus_tool_names() {
    let name_of = |update: Value| {
        let mut tr = EventTranslator::new(CliBackend::OpenCode);
        let events = tr.on_acp_update(&update);
        events
            .iter()
            .find_map(|event| {
                event["assistantMessageEvent"]["toolCall"]["name"]
                    .as_str()
                    .map(str::to_string)
            })
            .expect("tool call card")
    };
    // OpenCode titles shell calls with the raw command; the card must say bash.
    assert_eq!(
        name_of(json!({
            "sessionUpdate": "tool_call", "toolCallId": "t1", "kind": "execute",
            "title": "python3 - <<'EOF'\nprint(1)\nEOF",
            "rawInput": { "command": "python3 - <<'EOF'\nprint(1)\nEOF", "description": "Print one" }
        })),
        "bash"
    );
    assert_eq!(
        name_of(
            json!({ "sessionUpdate": "tool_call", "toolCallId": "t2", "kind": "fetch", "title": "https://x.dev" })
        ),
        "webfetch"
    );
    assert_eq!(
        name_of(
            json!({ "sessionUpdate": "tool_call", "toolCallId": "t3", "kind": "other", "title": "todowrite" })
        ),
        "todowrite"
    );
    assert_eq!(
        name_of(
            json!({ "sessionUpdate": "tool_call_update", "toolCallId": "t4", "kind": "other", "title": "a\nb", "status": "in_progress" })
        ),
        "tool"
    );
}

/// Fork a session on a fake agent that can load, and forks only if `can_fork`.
/// Returns the fork's session id and its reply (which echoes the prompt).
async fn fork_on_fake_acp(can_fork: bool) -> (Option<String>, String) {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!(
        "cetus-acp-fork-{}-{}",
        std::process::id(),
        ARTIFACT_SEQUENCE.fetch_add(1, Ordering::Relaxed)
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("fake-acp-fork.py");
    std::fs::write(
        &script,
        r#"#!/usr/bin/env python3
import json, sys
def reply(msg, result):
    print(json.dumps({"jsonrpc":"2.0","id":msg["id"],"result":result}), flush=True)
for raw in sys.stdin:
    msg = json.loads(raw)
    method = msg.get("method")
    if method == "initialize":
        reply(msg, {"protocolVersion":1,"agentCapabilities":{
            "loadSession":True,"sessionCapabilities":CAPS}})
    elif method == "session/load":
        reply(msg, {})
    elif method == "session/fork":
        reply(msg, {"sessionId":"fork-of-" + msg["params"]["sessionId"]})
    elif method == "session/new":
        reply(msg, {"sessionId":"fresh"})
    elif method == "session/prompt":
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{
            "sessionId":msg["params"]["sessionId"],
            "update":{"sessionUpdate":"agent_message_chunk","content":{
                "type":"text","text":"saw:" + msg["params"]["prompt"][0]["text"]}}
        }}), flush=True)
        reply(msg, {"stopReason":"end_turn"})
    elif "id" in msg:
        reply(msg, {})
"#
        .replace("CAPS", if can_fork { r#"{"fork":{}}"# } else { "{}" }),
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
    let sink = Arc::new(TestSink(std::sync::Mutex::new(Vec::new())));
    let session = spawn_acp_session(
        CliBackend::Kimi,
        &script.to_string_lossy(),
        &dir,
        None,
        Some("conv-fork".into()),
        Vec::new(),
        CliRunOpts {
            resume: Some("source".into()),
            fork: true,
            cold_start_preamble: Some("HANDOFF_MARKER".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let turn = session
        .start_turn("hi".into(), Vec::new(), sink as Arc<dyn EventSink>)
        .unwrap();
    let outcome = tokio::time::timeout(Duration::from_secs(10), turn)
        .await
        .expect("ACP fork turn timed out")
        .unwrap();
    session.shutdown();
    let _ = std::fs::remove_dir_all(dir);
    (
        outcome.resume_id,
        serde_json::to_string(&outcome.messages).unwrap(),
    )
}

#[tokio::test]
async fn acp_fork_branches_natively_or_replays_but_never_loads_the_source() {
    let (id, reply) = fork_on_fake_acp(true).await;
    assert_eq!(id.as_deref(), Some("fork-of-source"));
    assert!(!reply.contains("HANDOFF_MARKER"), "{reply}");

    let (id, reply) = fork_on_fake_acp(false).await;
    assert_eq!(id.as_deref(), Some("fresh"));
    assert!(reply.contains("HANDOFF_MARKER"), "{reply}");
}

/// Real fork check against installed CLIs (two tiny prompts each). Run with:
/// `cargo test -p cetus-bridge live_fork -- --ignored --nocapture`.
#[tokio::test]
#[ignore]
async fn live_fork_keeps_context_in_a_new_session() {
    let dir = std::env::temp_dir().join("cetus-live-fork");
    std::fs::create_dir_all(&dir).unwrap();
    let mut failures = Vec::new();
    for backend in [CliBackend::Codex, CliBackend::OpenCode, CliBackend::Kimi] {
        let mut source: Option<String> = None;
        for prompt in [
            "Remember the codeword WALRUS. Reply only OK. Do not use tools.",
            "Reply with only the codeword I gave you. Do not use tools.",
        ] {
            let sink: Arc<dyn EventSink> = Arc::new(TestSink(std::sync::Mutex::new(Vec::new())));
            let opts = CliRunOpts {
                resume: source.clone(),
                fork: source.is_some(),
                ..Default::default()
            };
            let bin = backend.default_bin();
            let turn = async {
                if backend == CliBackend::Codex {
                    let s =
                        spawn_codex_session(sink.clone(), bin, &dir, None, None, Vec::new(), opts)?;
                    let outcome = s.start_turn(prompt.into(), Vec::new(), sink)?.await?;
                    s.shutdown();
                    anyhow::Ok(outcome)
                } else {
                    let s = spawn_acp_session(backend, bin, &dir, None, None, Vec::new(), opts)?;
                    let outcome = s.start_turn(prompt.into(), Vec::new(), sink)?.await?;
                    s.shutdown();
                    anyhow::Ok(outcome)
                }
            };
            let outcome = match tokio::time::timeout(Duration::from_secs(90), turn).await {
                Ok(Ok(outcome)) => outcome,
                other => {
                    failures.push(format!("{backend:?}: {:?}", other.map(|r| r.map(|_| ()))));
                    break;
                }
            };
            let text = serde_json::to_string(&outcome.messages).unwrap();
            eprintln!(
                "{backend:?} {:?} err={:?} {text}",
                outcome.resume_id, outcome.error
            );
            if source.is_none() && outcome.error.is_some() {
                eprintln!("{backend:?} unavailable; skipping");
                break;
            }
            if source.is_some() && (outcome.resume_id == source || !text.contains("WALRUS")) {
                failures.push(format!(
                    "{backend:?}: fork lost context or reused the session"
                ));
            }
            source = outcome.resume_id;
        }
    }
    let _ = std::fs::remove_dir_all(dir);
    assert!(failures.is_empty(), "{failures:?}");
}
