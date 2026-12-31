//! `cetus session …`: read-only access to the user's chats, on this Mac and
//! on every paired one, for agents asked to pick up or refer to another chat.
//!
//! A paired Mac is asked over its live session (`remote_hosts`) with the same
//! JSON methods the phone uses, so nothing here needs an update on its side.
//! Both sources answer in one shape and are formatted here; the CLI prints
//! the text raw. Nothing in this module writes to a chat or opens it.

use host::{AppHandle, Manager};
use serde_json::{json, Value};

use crate::commands;
use crate::remote_hosts::{self, HostInfo};

const DEFAULT_LIMIT: usize = 30;
/// Longest tool input or output shown with `--tools`, in characters.
const TOOL_TEXT_MAX: usize = 4000;

enum Target {
    Local(String),
    Remote(HostInfo),
}

impl Target {
    fn name(&self) -> &str {
        match self {
            Target::Local(name) => name,
            Target::Remote(h) => &h.name,
        }
    }
}

fn targets(app: &AppHandle) -> Vec<Target> {
    std::iter::once(Target::Local(crate::remote_secure::mac_name()))
        .chain(remote_hosts::infos(app).into_iter().map(Target::Remote))
        .collect()
}

/// The one Mac `query` names: its exact name or id, else the only name that
/// contains it ("air" → "Jin's MacBook Air"). `this` is always this Mac.
fn pick(all: Vec<Target>, query: &str) -> Result<Target, String> {
    let q = query.trim().to_lowercase();
    let known = all
        .iter()
        .map(|t| format!("{:?}", t.name()))
        .collect::<Vec<_>>()
        .join(", ");
    let exact = |t: &Target| {
        t.name().to_lowercase() == q
            || match t {
                Target::Local(_) => q.is_empty() || q == "this",
                Target::Remote(h) => h.id.to_lowercase() == q,
            }
    };
    let (mut hits, rest): (Vec<_>, Vec<_>) = all.into_iter().partition(exact);
    if hits.is_empty() {
        hits = rest
            .into_iter()
            .filter(|t| t.name().to_lowercase().contains(&q))
            .collect();
    }
    match hits.len() {
        1 => Ok(hits.remove(0)),
        0 => Err(format!("no Mac matches {query:?}; known: {known}")),
        _ => Err(format!(
            "{query:?} matches more than one Mac; known: {known}. `cetus session hosts` lists ids"
        )),
    }
}

fn time(ms: i64) -> String {
    use chrono::TimeZone;
    match chrono::Local.timestamp_millis_opt(ms).single() {
        Some(t) if ms > 0 => t.format("%Y-%m-%d %H:%M").to_string(),
        _ => "unknown".into(),
    }
}

fn field<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or_default()
}

/// Titles and folders go on one line whatever they contain.
fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn title(conv: &Value) -> String {
    match one_line(field(conv, "title")) {
        t if t.is_empty() => "(untitled)".into(),
        t => t,
    }
}

pub fn hosts(app: &AppHandle) -> String {
    let mut out = Vec::new();
    for t in targets(app) {
        out.push(match t {
            Target::Local(name) => format!("{name}  this Mac"),
            Target::Remote(h) => {
                let mut line = format!("{}  {}  id {}", h.name, h.status, h.id);
                if h.status != "online" {
                    line.push_str(&format!("  last connected {}", time(h.last_seen_at)));
                }
                if let Some(e) = h.error {
                    line.push_str(&format!("  ({})", one_line(&e)));
                }
                line
            }
        });
    }
    if out.len() == 1 {
        out.push("No other Mac is paired (Settings → Remote → Other Macs).".into());
    }
    out.join("\n")
}

pub async fn list(
    app: &AppHandle,
    host: &str,
    query: &str,
    limit: Option<usize>,
) -> Result<String, String> {
    let all = targets(app);
    let everywhere = host.eq_ignore_ascii_case("all");
    let picked = if everywhere {
        all
    } else {
        vec![pick(all, host)?]
    };
    // Asked together: one slow Mac doesn't add to the wait for the others.
    let answers = futures_util::future::join_all(picked.iter().map(|t| async move {
        match t {
            Target::Local(_) => commands::list_conversations(app.state(), false)
                .await
                .map(|rows| (json!(rows), "this Mac".to_string())),
            Target::Remote(h) => match remote_hosts::list_conversations(app, h).await? {
                (rows, None) => Ok((rows, "online".into())),
                (rows, Some(at)) => Ok((
                    rows,
                    format!(
                        "{}; saved list from {}, chats can't be read until it is online",
                        h.status,
                        time(at)
                    ),
                )),
            },
        }
    }))
    .await;
    let mut out = Vec::new();
    for (t, answer) in picked.iter().zip(answers) {
        match answer {
            Ok((rows, note)) => out.push(format!(
                "## {} ({note})\n{}",
                t.name(),
                format_list(&rows, query, limit.unwrap_or(DEFAULT_LIMIT))
            )),
            // With several Macs, one that fails must not hide the rest.
            Err(e) if everywhere => out.push(format!("## {}\n{e}", t.name())),
            Err(e) => return Err(e),
        }
    }
    Ok(out.join("\n\n"))
}

/// Newest first; every word of `query` must be in the title.
fn format_list(rows: &Value, query: &str, limit: usize) -> String {
    let words: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
    let updated = |c: &Value| c.get("updatedAt").and_then(Value::as_i64).unwrap_or(0);
    let mut hits: Vec<&Value> = rows
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| {
            let t = field(c, "title").to_lowercase();
            words.iter().all(|w| t.contains(w.as_str()))
        })
        .collect();
    if hits.is_empty() {
        return "No matching chats. Titles only are searched, and archived chats are not listed."
            .into();
    }
    hits.sort_by_key(|c| std::cmp::Reverse(updated(c)));
    let mut out: Vec<String> = hits
        .iter()
        .take(limit)
        .map(|c| {
            let running = if field(c, "runState") == "running" {
                "  [running]"
            } else {
                ""
            };
            format!(
                "{}  {}  {}{running}  {}",
                field(c, "id"),
                time(updated(c)),
                title(c),
                one_line(field(c, "workspaceDir"))
            )
        })
        .collect();
    if hits.len() > limit {
        out.push(format!(
            "… {} more; narrow with --query or raise --limit",
            hits.len() - limit
        ));
    }
    out.join("\n")
}

pub async fn read(
    app: &AppHandle,
    host: &str,
    id: &str,
    last: Option<usize>,
    tools: bool,
) -> Result<String, String> {
    let target = pick(targets(app), host)?;
    let missing = |e: String| {
        if e.contains("conversation not found") {
            format!(
                "no chat {id} on {}; `cetus session list --host all --query <title>` finds it",
                target.name()
            )
        } else {
            e
        }
    };
    let snapshot = match &target {
        Target::Local(_) => {
            let s = commands::switch_conversation(app.state(), id.to_string())
                .await
                .map_err(missing)?;
            json!({ "conversation": s.conversation, "messages": s.messages })
        }
        // Everything: `--last` counts shown messages, and the host's own limit
        // would count tool traffic too.
        Target::Remote(h) => {
            remote_hosts::ask(app, h, "conversations.get", json!({ "id": id, "limit": 0 }))
                .await
                .map_err(missing)?
        }
    };
    Ok(format_chat(&snapshot, target.name(), last, tools))
}

fn format_chat(snapshot: &Value, host: &str, last: Option<usize>, tools: bool) -> String {
    let conv = &snapshot["conversation"];
    let shown: Vec<String> = snapshot["messages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| format_message(m, tools))
        .collect();
    let skip = last.map_or(0, |n| shown.len().saturating_sub(n));
    let mut out = vec![format!(
        "# {}\nMac: {host}\nFolder: {}\nRuntime: {}\nUpdated: {}\nMessages: {}",
        title(conv),
        one_line(field(conv, "workspaceDir")),
        field(conv, "backend"),
        time(conv.get("updatedAt").and_then(Value::as_i64).unwrap_or(0)),
        if skip > 0 {
            format!("last {} of {}", shown.len() - skip, shown.len())
        } else {
            shown.len().to_string()
        }
    )];
    out.extend(shown.into_iter().skip(skip));
    if field(conv, "runState") == "running" {
        out.push("(A turn is running now; its latest messages may be missing here.)".into());
    }
    out.join("\n\n")
}

fn cap(s: &str) -> String {
    match s.char_indices().nth(TOOL_TEXT_MAX) {
        Some((at, _)) => format!("{}\n… (truncated)", &s[..at]),
        None => s.to_string(),
    }
}

/// One message as text, or None when nothing in it is shown: thinking never
/// is, tool calls and results only with `tools`.
fn format_message(m: &Value, tools: bool) -> Option<String> {
    let blocks = || {
        m.get("content")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
    };
    let of_type = |t: &'static str| blocks().filter(move |b| field(b, "type") == t);
    let role = field(m, "role");
    if role == "toolResult" {
        if !tools {
            return None;
        }
        let text = match m.get("content") {
            Some(Value::String(s)) => s.clone(),
            _ => of_type("text")
                .map(|b| field(b, "text"))
                .collect::<Vec<_>>()
                .join("\n"),
        };
        return Some(format!("[tool result]\n{}", cap(text.trim())));
    }
    if role != "user" && role != "assistant" {
        return None;
    }
    let mut parts: Vec<String> = crate::search_index::message_text(m).into_iter().collect();
    let images = of_type("image").count();
    if images > 0 {
        parts.push(format!("[{images} image(s), not shown]"));
    }
    if tools {
        parts.extend(of_type("toolCall").map(|b| {
            format!(
                "[tool call: {}] {}",
                field(b, "name"),
                cap(&b.get("arguments").unwrap_or(&Value::Null).to_string())
            )
        }));
    }
    (!parts.is_empty()).then(|| format!("[{role}]\n{}", parts.join("\n")))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mac(id: &str, name: &str) -> Target {
        Target::Remote(HostInfo {
            id: id.into(),
            name: name.into(),
            status: "online".into(),
            via: None,
            error: None,
            paired_at: 0,
            last_seen_at: 0,
            latency_ms: None,
        })
    }

    #[test]
    fn a_mac_is_picked_by_name_id_or_unique_part() {
        let all = || {
            vec![
                Target::Local("MacBook Pro".into()),
                mac("a1", "MacBook Air"),
                mac("b2", "MacBook Air 2"),
            ]
        };
        let name = |q: &str| pick(all(), q).map(|t| t.name().to_string());
        assert_eq!(name("").unwrap(), "MacBook Pro");
        assert_eq!(name("this").unwrap(), "MacBook Pro");
        assert_eq!(name("macbook air").unwrap(), "MacBook Air");
        assert_eq!(name("B2").unwrap(), "MacBook Air 2");
        assert_eq!(name("pro").unwrap(), "MacBook Pro");
        assert!(name("air").unwrap_err().contains("more than one"));
        assert!(name("mini").unwrap_err().contains("no Mac matches"));
    }

    #[test]
    fn list_filters_by_title_and_keeps_the_newest() {
        let rows = json!([
            { "id": "old", "title": "Fix login", "updatedAt": 1000, "workspaceDir": "/a" },
            { "id": "new", "title": "login\npage", "updatedAt": 2000, "workspaceDir": "/a",
              "runState": "running" },
            { "id": "other", "title": "终面准备", "updatedAt": 3000, "workspaceDir": "/a" },
        ]);
        let out = format_list(&rows, "LOGIN", 1);
        assert!(out.starts_with("new  "));
        assert!(out.contains("login page  [running]"));
        assert!(!out.contains("other"));
        assert!(out.contains("1 more"));
        assert!(format_list(&rows, "终面", 5).starts_with("other"));
        assert!(format_list(&rows, "nope", 5).contains("No matching"));
    }

    #[test]
    fn a_chat_shows_prose_and_tools_only_on_request() {
        let snap = json!({
            "conversation": { "title": "T", "workspaceDir": "/w", "backend": "codex",
                              "updatedAt": 1000, "runState": "idle" },
            "messages": [
                { "role": "user", "content": "first" },
                { "role": "assistant", "content": [
                    { "type": "thinking", "thinking": "secret" },
                    { "type": "toolCall", "name": "Bash", "arguments": { "command": "ls" } } ] },
                { "role": "toolResult", "content": [{ "type": "text", "text": "字".repeat(5000) }] },
                { "role": "assistant", "content": [{ "type": "text", "text": "answer" }] },
            ],
        });
        let plain = format_chat(&snap, "Air", None, false);
        assert!(plain.contains("Messages: 2") && plain.contains("[user]\nfirst"));
        assert!(!plain.contains("secret") && !plain.contains("Bash") && !plain.contains('字'));
        let last = format_chat(&snap, "Air", Some(1), false);
        assert!(last.contains("last 1 of 2") && !last.contains("first"));
        let full = format_chat(&snap, "Air", None, true);
        assert!(full.contains("[tool call: Bash]") && full.contains("… (truncated)"));
        assert!(!full.contains("secret"));
    }
}
