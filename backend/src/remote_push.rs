//! Push notifications to paired iPhones.
//!
//! A phone that allows notifications registers over its encrypted session
//! (`push.register {token, env, key, approvals, finished}`): its APNs device
//! token and a random 32-byte key it generated for this Mac. When a
//! conversation needs the user (a CLI runtime's permission prompt or question)
//! or a run finishes, we encrypt the notification's text with that key
//! (ChaCha20-Poly1305, `nonce ‖ ciphertext ‖ tag`, base64) and hand it to the
//! relay's `/v1/push`, which holds the APNs credentials. The relay only sees
//! the ciphertext and a category; the phone's notification service extension
//! decrypts it before the banner shows.
//!
//! Phones with the app on screen (`push.presence {foreground: true}`) are
//! skipped — their live session already shows the card.
//!
//! While this Mac is online (see [`crate::mac_presence`]) phones that opted in
//! (`quietWhenMacActive`, default on) get nothing, however long that lasts:
//! the Mac shows its own banner, like a chat app that mutes the phone while
//! the desktop is online. Once the user leaves, an approval or question that
//! is still open goes out, because an agent is stuck on it. A finished run
//! goes out only if they were already gone when it finished ([`verdict`]).
//!
//! Approvals and questions are pushed straight off the `app-event` stream.
//! "Finished" is not: whether a run is really done (no queued follow-up about
//! to auto-deliver, not aborted by the user, no async Agent/Workflow still
//! working) is known only to the UI, which already decides that for the
//! desktop banner — so the UI calls [`push_finished`] at the same moment.

use std::collections::{BTreeSet, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use chacha20poly1305::{
    aead::{Aead, AeadCore, KeyInit, OsRng},
    ChaCha20Poly1305, Key,
};
use host::{AppHandle, Manager};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::remote_secure::SecureState;
use crate::AppState;

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;
/// Keeps the encrypted payload well under APNs' 4 KB limit.
const BODY_MAX: usize = 240;
const TITLE_MAX: usize = 80;
/// How often a held push checks whether the user has left the Mac.
const HOLD_CHECK: Duration = Duration::from_secs(15);

/// Held approval/question pushes still awaiting an answer: `conv \0 requestId`.
/// Cleared by `cli_control_resolved` / `agent_end`, or once the push goes out.
static HELD: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushRegistration {
    /// APNs device token, hex.
    pub token: String,
    /// "sandbox" (debug builds) or "production".
    pub env: String,
    /// The phone's ChaCha20-Poly1305 key for this Mac, base64.
    pub key: String,
    #[serde(default = "yes")]
    pub approvals: bool,
    #[serde(default = "yes")]
    pub finished: bool,
    /// No pushes while this Mac is online.
    #[serde(default = "yes")]
    pub quiet_when_mac_active: bool,
}

fn yes() -> bool {
    true
}

impl PushRegistration {
    pub fn from_params(params: &Value) -> Result<Self, String> {
        let token = params["token"].as_str().unwrap_or("").to_ascii_lowercase();
        if token.len() < 32 || token.len() > 200 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("bad token".into());
        }
        let env = match params["env"].as_str() {
            Some(e @ ("sandbox" | "production")) => e.to_string(),
            _ => return Err("bad env".into()),
        };
        let key = params["key"].as_str().unwrap_or("").to_string();
        if B64.decode(&key).map(|k| k.len()) != Ok(32) {
            return Err("bad key".into());
        }
        Ok(Self {
            token,
            env,
            key,
            approvals: params["approvals"].as_bool().unwrap_or(true),
            finished: params["finished"].as_bool().unwrap_or(true),
            quiet_when_mac_active: params["quietWhenMacActive"].as_bool().unwrap_or(true),
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
enum Kind {
    Approval,
    Question,
    Done,
}

impl Kind {
    fn category(self) -> &'static str {
        match self {
            Kind::Approval => "CETUS_APPROVAL",
            Kind::Question => "CETUS_QUESTION",
            Kind::Done => "CETUS_DONE",
        }
    }
}

/// What a push says, before encryption.
#[derive(Debug, Clone, PartialEq)]
struct Notice {
    kind: Kind,
    title: String,
    body: String,
    conversation_id: String,
    request_id: Option<Value>,
    /// Owner inbox item behind a question push (to see if it was answered).
    inbox_id: Option<String>,
}

fn clip(s: &str, max: usize) -> String {
    let s = s.trim();
    if s.chars().count() <= max {
        return s.to_string();
    }
    let mut out: String = s.chars().take(max - 1).collect();
    out.push('…');
    out
}

/// The notice for one `app-event` payload, if it is worth a push.
/// `title` resolves a conversation id to its title.
fn notice(payload: &Value, title: impl Fn(&str) -> String) -> Option<Notice> {
    // An Owner asked for something (approval, question, blocker, charter).
    // Tapping opens the item; older phones open the run that asked.
    if payload.get("type").and_then(Value::as_str) == Some("owner_inbox_added") {
        let item = payload.get("item")?;
        let conv = item.get("conversationId").and_then(Value::as_str)?;
        let owner = payload
            .get("ownerName")
            .and_then(Value::as_str)
            .unwrap_or("Owner");
        let what = item.get("title").and_then(Value::as_str).unwrap_or("");
        return Some(Notice {
            kind: Kind::Question,
            title: owner.to_string(),
            body: if what.is_empty() {
                "Needs your input.".to_string()
            } else {
                what.to_string()
            },
            conversation_id: conv.to_string(),
            request_id: None,
            inbox_id: item.get("id").and_then(Value::as_str).map(str::to_string),
        });
    }
    if payload.get("type").and_then(Value::as_str) != Some("pi_event") {
        return None;
    }
    let conv = payload.get("conversationId").and_then(Value::as_str)?;
    let event = payload.get("event")?;
    match event.get("type").and_then(Value::as_str)? {
        "cli_control_request" => {
            let tool = event.get("toolName").and_then(Value::as_str).unwrap_or("");
            let question = tool == "AskUserQuestion"
                || event.get("requestKind").and_then(Value::as_str) == Some("request_user_input");
            let body = if question {
                let q = event
                    .pointer("/input/questions/0")
                    .and_then(|q| q.get("question").or_else(|| q.get("header")))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                if q.is_empty() {
                    "The agent has a question for you.".to_string()
                } else {
                    q.to_string()
                }
            } else {
                let detail = approval_detail(event.get("input").unwrap_or(&Value::Null));
                match (tool.is_empty(), detail) {
                    (true, _) => "Needs your approval.".to_string(),
                    (false, Some(d)) => format!("Allow {tool}: {d}"),
                    (false, None) => format!("Allow {tool}?"),
                }
            };
            Some(Notice {
                kind: if question {
                    Kind::Question
                } else {
                    Kind::Approval
                },
                title: title(conv),
                body,
                conversation_id: conv.to_string(),
                request_id: event.get("requestId").cloned(),
                inbox_id: None,
            })
        }
        _ => None,
    }
}

/// The most telling field of a tool's input: the command, path or URL.
fn approval_detail(input: &Value) -> Option<String> {
    [
        "command",
        "file_path",
        "path",
        "url",
        "pattern",
        "description",
    ]
    .iter()
    .find_map(|k| input.get(*k).and_then(Value::as_str))
    .map(|s| s.lines().next().unwrap_or("").to_string())
    .filter(|s| !s.trim().is_empty())
}

fn seal(key_b64: &str, plain: &[u8]) -> Option<String> {
    let key = B64.decode(key_b64).ok().filter(|k| k.len() == 32)?;
    let cipher = ChaCha20Poly1305::new(Key::from_slice(&key));
    let nonce = ChaCha20Poly1305::generate_nonce(&mut OsRng);
    let sealed = cipher.encrypt(&nonce, plain).ok()?;
    let mut out = nonce.to_vec();
    out.extend_from_slice(&sealed);
    Some(B64.encode(out))
}

fn plaintext(n: &Notice, sid: &str) -> Vec<u8> {
    let mut v = json!({
        "t": clip(&n.title, TITLE_MAX),
        "b": clip(&n.body, BODY_MAX),
        "c": n.conversation_id,
        "k": n.kind.category(),
        "s": sid,
    });
    if let Some(r) = &n.request_id {
        v["r"] = r.clone();
    }
    if let Some(i) = &n.inbox_id {
        v["i"] = json!(i);
    }
    serde_json::to_vec(&v).unwrap_or_default()
}

fn relay_http(relay_ws: &str) -> String {
    if let Some(rest) = relay_ws.strip_prefix("wss://") {
        format!("https://{rest}")
    } else if let Some(rest) = relay_ws.strip_prefix("ws://") {
        format!("http://{rest}")
    } else {
        relay_ws.to_string()
    }
}

fn conversation_title(state: &AppState, id: &str) -> String {
    state
        .store
        .get(id)
        .ok()
        .flatten()
        .map(|c| c.title.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "Untitled".to_string())
}

fn remote_enabled(state: &AppState) -> bool {
    state
        .store
        .get_setting("remote.enabled")
        .ok()
        .flatten()
        .as_deref()
        == Some("true")
}

/// Called for every `app-event` (cheap unless it's one we push for).
pub fn on_app_event(app: &AppHandle, payload: &Value) {
    // Fast path: most events are token deltas.
    let ty = payload.pointer("/event/type").and_then(Value::as_str);
    let owner_ask = payload.get("type").and_then(Value::as_str) == Some("owner_inbox_added");
    if matches!(ty, Some("cli_control_resolved" | "agent_end")) {
        release_held(payload);
        return;
    }
    if !owner_ask && ty != Some("cli_control_request") {
        return;
    }
    let state = app.state::<AppState>();
    if !remote_enabled(&state) {
        return;
    }
    if let Some(n) = notice(payload, |id| conversation_title(&state, id)) {
        send(app, n);
    }
}

/// A run really finished — the UI fires this exactly when it shows (or would
/// show) the desktop "finished" banner. `body` is that banner's text.
#[host::command]
pub async fn push_finished(
    app: AppHandle,
    conversation_id: String,
    body: String,
) -> Result<(), String> {
    let state = app.state::<AppState>();
    if !remote_enabled(&state) {
        return Ok(());
    }
    let n = Notice {
        kind: Kind::Done,
        title: conversation_title(&state, &conversation_id),
        body,
        conversation_id,
        request_id: None,
        inbox_id: None,
    };
    send(&app, n);
    Ok(())
}

fn held_key(conv: &str, request_id: &Value) -> String {
    format!("{conv}\0{request_id}")
}

/// An approval was answered (anywhere) or the run ended: its held push is moot.
fn release_held(payload: &Value) {
    let Some(conv) = payload.get("conversationId").and_then(Value::as_str) else {
        return;
    };
    let mut held = HELD.lock().unwrap();
    if held.is_empty() {
        return;
    }
    match payload.pointer("/event/requestId") {
        Some(r)
            if payload.pointer("/event/type").and_then(Value::as_str)
                == Some("cli_control_resolved") =>
        {
            held.remove(&held_key(conv, r));
        }
        _ => {
            let prefix = format!("{conv}\0");
            held.retain(|k| !k.starts_with(&prefix));
        }
    }
}

#[derive(Debug, PartialEq)]
enum Verdict {
    Hold,
    Drop,
    Send,
}

/// What to do with a push held for `held` seconds. `idle` is how long the Mac
/// has gone without input: less than `held` means the user was still there
/// after the banner showed.
fn verdict(kind: Kind, waiting: bool, online: bool, held: f64, idle: f64) -> Verdict {
    if !waiting {
        Verdict::Drop
    } else if online {
        Verdict::Hold
    } else if kind == Kind::Done && idle < held {
        Verdict::Drop
    } else {
        Verdict::Send
    }
}

/// Is this held notice still waiting on the user?
fn still_waiting(app: &AppHandle, n: &Notice) -> bool {
    let state = app.state::<AppState>();
    match (&n.kind, &n.request_id, &n.inbox_id) {
        (Kind::Done, _, _) => state
            .store
            .get(&n.conversation_id)
            .ok()
            .flatten()
            .is_some_and(|c| c.unread_at.is_some()),
        (_, _, Some(item)) => state
            .store
            .get_owner_inbox(item)
            .ok()
            .flatten()
            .is_some_and(|i| i.status == "open"),
        (_, Some(r), _) => HELD
            .lock()
            .unwrap()
            .contains(&held_key(&n.conversation_id, r)),
        // Nothing to check against: better a late push than none.
        _ => true,
    }
}

/// The phones that want this kind of notice.
fn targets_for(secure: &SecureState, n: &Notice) -> Vec<(String, PushRegistration)> {
    secure
        .push_targets()
        .into_iter()
        .filter(|(_, p)| {
            if n.kind == Kind::Done {
                p.finished
            } else {
                p.approvals
            }
        })
        .collect()
}

/// Push `n` now, or, for phones that stay quiet while the Mac is online, once
/// the user has left it and only if [`verdict`] says it's still worth it.
fn send(app: &AppHandle, n: Notice) {
    let secure = app.state::<Arc<SecureState>>().inner().clone();
    let targets = targets_for(&secure, &n);
    if targets.is_empty() {
        return;
    }
    let (held, now): (Vec<_>, Vec<_>) = if crate::mac_presence::mac_online() {
        targets
            .into_iter()
            .partition(|(_, p)| p.quiet_when_mac_active)
    } else {
        (Vec::new(), targets)
    };
    if !held.is_empty() {
        if let (Kind::Approval | Kind::Question, Some(r), None) =
            (&n.kind, &n.request_id, &n.inbox_id)
        {
            HELD.lock().unwrap().insert(held_key(&n.conversation_id, r));
        }
        let app = app.clone();
        let n = n.clone();
        let devices: HashSet<String> = held.into_iter().map(|(d, _)| d).collect();
        host::async_runtime::spawn(async move {
            let since = Instant::now();
            loop {
                tokio::time::sleep(HOLD_CHECK).await;
                match verdict(
                    n.kind,
                    still_waiting(&app, &n),
                    crate::mac_presence::mac_online(),
                    since.elapsed().as_secs_f64(),
                    crate::mac_presence::idle_seconds(),
                ) {
                    Verdict::Hold => {}
                    Verdict::Drop => return,
                    Verdict::Send => break,
                }
            }
            if let Some(r) = &n.request_id {
                HELD.lock()
                    .unwrap()
                    .remove(&held_key(&n.conversation_id, r));
            }
            // Re-read registrations: a phone may have unpaired or changed its
            // preferences during the hold.
            let secure = app.state::<Arc<SecureState>>().inner().clone();
            let targets: Vec<_> = targets_for(&secure, &n)
                .into_iter()
                .filter(|(d, _)| devices.contains(d))
                .collect();
            deliver(&app, n, targets);
        });
    }
    deliver(app, n, now);
}

/// Encrypt `n` for each target and hand it to the relay.
fn deliver(app: &AppHandle, n: Notice, targets: Vec<(String, PushRegistration)>) {
    if targets.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    let secure = app.state::<Arc<SecureState>>().inner().clone();
    let url = format!(
        "{}/v1/push?sid={}",
        relay_http(&secure.relay_url(&state.store)),
        secure.server_id
    );
    let auth = format!("Bearer {}", secure.relay_key());
    let app = app.clone();
    host::async_runtime::spawn(async move {
        let client = reqwest::Client::new();
        let plain = plaintext(&n, &secure.server_id);
        for (device, reg) in targets {
            let Some(e) = seal(&reg.key, &plain) else {
                continue;
            };
            let mut body = json!({
                "token": reg.token,
                "env": reg.env,
                "category": n.kind.category(),
                "e": e,
                "sid": secure.server_id,
            });
            // A newer "finished" for the same chat replaces the older banner.
            if n.kind == Kind::Done {
                body["collapseId"] = json!(format!("done-{}", clip(&n.conversation_id, 40)));
            }
            let res = client
                .post(&url)
                .header("authorization", &auth)
                .json(&body)
                .timeout(std::time::Duration::from_secs(15))
                .send()
                .await;
            match res {
                Ok(r) if r.status().is_success() => {}
                Ok(r) => {
                    let status = r.status();
                    let reply: Value = r.json().await.unwrap_or(Value::Null);
                    let reason = reply["reason"].as_str().unwrap_or("");
                    tracing::warn!("remote push to {device} failed: {status} {reply}");
                    // The phone uninstalled the app or the token rotated.
                    if matches!(
                        reason,
                        "BadDeviceToken" | "Unregistered" | "DeviceTokenNotForTopic"
                    ) {
                        let state = app.state::<AppState>();
                        secure.set_push(&state.store, &device, None);
                    }
                }
                Err(e) => tracing::warn!("remote push to {device} failed: {e}"),
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(conv: &str, inner: Value) -> Value {
        json!({"type": "pi_event", "conversationId": conv, "event": inner})
    }

    #[test]
    fn approval_names_tool_and_command() {
        let n = notice(
            &event(
                "c1",
                json!({"type": "cli_control_request", "requestId": "r1", "toolName": "Bash",
                       "input": {"command": "rm -rf build\necho done"}}),
            ),
            |_| "Fix CI".into(),
        )
        .unwrap();
        assert_eq!(n.kind, Kind::Approval);
        assert_eq!(n.title, "Fix CI");
        assert_eq!(n.body, "Allow Bash: rm -rf build");
        assert_eq!(n.request_id, Some(json!("r1")));
    }

    #[test]
    fn question_uses_first_question() {
        let n = notice(
            &event(
                "c1",
                json!({"type": "cli_control_request", "requestId": 7, "toolName": "AskUserQuestion",
                       "input": {"questions": [{"question": "Which DB?"}]}}),
            ),
            |_| "t".into(),
        )
        .unwrap();
        assert_eq!(n.kind, Kind::Question);
        assert_eq!(n.body, "Which DB?");
        let n = notice(
            &event(
                "c1",
                json!({"type": "cli_control_request", "requestKind": "request_user_input", "source": "codex"}),
            ),
            |_| "t".into(),
        )
        .unwrap();
        assert_eq!(n.kind, Kind::Question);
    }

    #[test]
    fn finished_is_left_to_the_ui_and_noise_is_skipped() {
        // "Finished" pushes come from `push_finished`, never the raw stream.
        assert!(notice(&event("c", json!({"type": "agent_end"})), |_| "t".into()).is_none());
        assert!(
            notice(&event("c", json!({"type": "message_update"})), |_| "t"
                .into())
            .is_none()
        );
        assert!(notice(&json!({"type": "conversation_updated"}), |_| "t".into()).is_none());
    }

    #[test]
    fn owner_ask_carries_its_inbox_item() {
        let n = notice(
            &json!({"type": "owner_inbox_added", "ownerName": "SEO Growth",
                    "item": {"id": "inb_1", "conversationId": "c1", "title": "Publish 3 pages?"}}),
            |_| "t".into(),
        )
        .unwrap();
        let v: Value = serde_json::from_slice(&plaintext(&n, "sid")).unwrap();
        assert_eq!(v["i"], json!("inb_1"));
        assert_eq!(v["c"], json!("c1"));
        assert_eq!(v["t"], json!("SEO Growth"));
    }

    #[test]
    fn sealed_payload_opens_with_the_key() {
        let key = B64.encode([7u8; 32]);
        let sealed = B64.decode(seal(&key, b"hello").unwrap()).unwrap();
        let cipher = ChaCha20Poly1305::new(Key::from_slice(&[7u8; 32]));
        let (nonce, ct) = sealed.split_at(12);
        let plain = cipher
            .decrypt(chacha20poly1305::Nonce::from_slice(nonce), ct)
            .unwrap();
        assert_eq!(plain, b"hello");
    }

    #[test]
    fn registration_validates() {
        let ok = json!({"token": "ab".repeat(32), "env": "sandbox", "key": B64.encode([1u8; 32])});
        let reg = PushRegistration::from_params(&ok).unwrap();
        assert!(reg.approvals && reg.finished && reg.quiet_when_mac_active);
        let mut off = ok.clone();
        off["quietWhenMacActive"] = json!(false);
        assert!(
            !PushRegistration::from_params(&off)
                .unwrap()
                .quiet_when_mac_active
        );
        let mut bad = ok.clone();
        bad["env"] = json!("dev");
        assert!(PushRegistration::from_params(&bad).is_err());
        let mut bad = ok;
        bad["key"] = json!("short");
        assert!(PushRegistration::from_params(&bad).is_err());
    }

    #[test]
    fn held_approvals_release_on_answer_or_run_end() {
        let k1 = held_key("hc", &json!("r1"));
        let k2 = held_key("hc", &json!(2));
        HELD.lock().unwrap().extend([k1.clone(), k2.clone()]);
        release_held(&event(
            "hc",
            json!({"type": "cli_control_resolved", "requestId": "r1"}),
        ));
        assert!(!HELD.lock().unwrap().contains(&k1));
        assert!(HELD.lock().unwrap().contains(&k2));
        release_held(&event("hc", json!({"type": "agent_end"})));
        assert!(!HELD.lock().unwrap().contains(&k2));
    }

    #[test]
    #[ignore = "reads this machine's live input state"]
    fn print_presence() {
        println!(
            "mac_online = {}, idle = {:.0}s",
            crate::mac_presence::mac_online(),
            crate::mac_presence::idle_seconds()
        );
    }

    #[test]
    fn held_pushes_wait_for_the_user_to_leave() {
        // Online: quiet, no matter how long it has been.
        for kind in [Kind::Approval, Kind::Question, Kind::Done] {
            assert_eq!(verdict(kind, true, true, 7200.0, 300.0), Verdict::Hold);
            // Dealt with on the Mac.
            assert_eq!(verdict(kind, false, true, 15.0, 1.0), Verdict::Drop);
            assert_eq!(verdict(kind, false, false, 900.0, 900.0), Verdict::Drop);
            // Gone before it came up.
            assert_eq!(verdict(kind, true, false, 500.0, 600.0), Verdict::Send);
        }
        // They were around after it came up, then left: a blocked agent still
        // needs them, a finished run doesn't.
        assert_eq!(
            verdict(Kind::Approval, true, false, 900.0, 20.0),
            Verdict::Send
        );
        assert_eq!(verdict(Kind::Done, true, false, 900.0, 20.0), Verdict::Drop);
    }

    #[test]
    fn clip_and_relay_url() {
        assert_eq!(clip("abcdef", 4), "abc…");
        assert_eq!(
            relay_http("wss://relay.cetus.run"),
            "https://relay.cetus.run"
        );
    }
}
