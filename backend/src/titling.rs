//! Automatic conversation titles, written by the runtime the chat runs on.
//!
//! After the first prompt the sidebar shows its first line. A better title
//! then comes from the runtime itself:
//!   * Claude Code answers a `generate_session_title` control request;
//!   * Codex only reports renames, so a short ephemeral `codex exec` names it;
//!   * ACP runtimes title their own sessions, which the bridge reports as a
//!     `session_title` event (see `acp_session.rs`).
//!
//! These run beside the chat's own session, so nothing leaks into its context.
//! Any failure leaves the first line in place.

use anyhow::{bail, Context, Result};
use cetus_bridge::cli_agent::CliBackend;
use serde_json::{json, Value};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

/// The topic is set early; a pasted file past this only costs tokens.
const MAX_SOURCE_CHARS: usize = 1500;
const MAX_TITLE_CHARS: usize = 60;
const TIMEOUT: Duration = Duration::from_secs(45);

/// A title for a chat that opens with `message`, or `None` when `backend`
/// names its sessions by itself.
pub async fn generate_title(backend: CliBackend, message: &str) -> Result<Option<String>> {
    let source: String = message.trim().chars().take(MAX_SOURCE_CHARS).collect();
    let raw = match backend {
        CliBackend::ClaudeCode => tokio::time::timeout(TIMEOUT, claude_title(&source)).await,
        CliBackend::Codex => tokio::time::timeout(TIMEOUT, codex_title(&source)).await,
        _ => return Ok(None),
    }
    .context("titling timed out")??;
    let title = sanitize(&raw);
    if title.is_empty() {
        bail!("titling produced an empty title");
    }
    Ok(Some(title))
}

async fn claude_title(source: &str) -> Result<String> {
    let mut child = Command::new(CliBackend::ClaudeCode.default_bin())
        .args([
            "--safe-mode",
            "-p",
            "--output-format",
            "stream-json",
            "--input-format",
            "stream-json",
            "--verbose",
            "--no-session-persistence",
        ])
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()?;
    let mut stdin = child.stdin.take().context("no stdin")?;
    let stdout = child.stdout.take().context("no stdout")?;
    for request in [
        json!({ "subtype": "initialize" }),
        json!({ "subtype": "generate_session_title", "description": source, "persist": false }),
    ] {
        let line = json!({
            "type": "control_request",
            "request_id": request["subtype"],
            "request": request,
        });
        stdin.write_all(format!("{line}\n").as_bytes()).await?;
    }
    stdin.flush().await?;
    let mut lines = BufReader::new(stdout).lines();
    while let Some(line) = lines.next_line().await? {
        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let response = &value["response"];
        if response["request_id"] != "generate_session_title" {
            continue;
        }
        return match response.pointer("/response/title").and_then(Value::as_str) {
            Some(title) => Ok(title.to_string()),
            None => bail!("claude refused to title the chat: {response}"),
        };
    }
    bail!("claude exited without a title")
}

async fn codex_title(source: &str) -> Result<String> {
    // The message is data to label, never a request to act on.
    let prompt = format!(
        "Reply with only a title of 2 to 6 words, in the language of the message, naming the \
         topic of a chat that opens with the message below. Do not answer it or use any tools.\n\n\
         <message>\n{source}\n</message>"
    );
    let output = Command::new(CliBackend::Codex.default_bin())
        .args([
            "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "-c",
            "model_reasoning_effort=\"low\"",
            &prompt,
        ])
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output()
        .await?;
    if !output.status.success() {
        bail!("codex exec exited with {}", output.status);
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// First line, without the quotes, "Title:" label or full stop models add.
pub fn sanitize(raw: &str) -> String {
    let line = raw.lines().map(str::trim).find(|l| !l.is_empty());
    let line = line.unwrap_or_default().trim_start_matches(['#', '*', ' ']);
    let line = line.strip_prefix("Title:").unwrap_or(line);
    line.trim_matches(|c: char| c.is_whitespace() || "\"'`*“”‘’「」《》.。".contains(c))
        .chars()
        .take(MAX_TITLE_CHARS)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_strips_what_models_wrap_titles_in() {
        assert_eq!(
            sanitize("\n\"OAuth Refresh Tokens.\"\nmore"),
            "OAuth Refresh Tokens"
        );
        assert_eq!(sanitize("**Title: Visa photo size**"), "Visa photo size");
        assert_eq!(sanitize("「日本签证照片尺寸」"), "日本签证照片尺寸");
        assert_eq!(sanitize("  \n"), "");
    }

    /// Spends a small real request on each installed CLI:
    /// `cargo test titles_from_real -- --ignored --nocapture`
    #[tokio::test]
    #[ignore]
    async fn titles_from_real_runtimes() {
        let ask = "帮我看看 OAuth refresh token 什么时候过期，以及怎么轮换";
        let (claude, codex) = tokio::join!(
            generate_title(CliBackend::ClaudeCode, ask),
            generate_title(CliBackend::Codex, ask)
        );
        println!("claude: {claude:?}\ncodex: {codex:?}");
        assert!(claude.unwrap().is_some() && codex.unwrap().is_some());
    }
}
