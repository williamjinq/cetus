use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteWorkspace {
    pub target: String,
    pub port: Option<u16>,
    pub path: String,
}

impl RemoteWorkspace {
    pub fn display(&self) -> String {
        match self.port {
            Some(port) => format!("ssh://{}:{}{}", self.target, port, self.path),
            None => format!("{}:{}", self.target, self.path),
        }
    }

    pub fn ssh_args(&self) -> Vec<String> {
        let mut args = Vec::new();
        if let Some(port) = self.port {
            args.push("-p".to_string());
            args.push(port.to_string());
        }
        args.push(self.target.clone());
        args
    }
}

/// Parse the two workspace forms Cetus accepts for Remote SSH:
///
/// - `ssh://[user@]host[:port]/absolute/path`
/// - `[user@]host:/absolute/path` (OpenSSH/scp style)
pub fn parse_remote_workspace(raw: &str) -> Option<RemoteWorkspace> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }

    // A Windows drive path (for example `C:\\Users\\me` or `C:/Users/me`)
    // looks like scp's `host:path` syntax. Treat the drive prefix as local
    // before considering the scp form, regardless of the host OS running this
    // parser (workspace values may be persisted and read cross-platform).
    if matches!(s.as_bytes(), [drive, b':', ..] if drive.is_ascii_alphabetic()) {
        return None;
    }

    if let Some(rest) = s.strip_prefix("ssh://") {
        let slash = rest.find('/')?;
        let authority = &rest[..slash];
        let path = &rest[slash..];
        if authority.is_empty() || path.len() <= 1 {
            return None;
        }
        let (target, port) = split_port(authority);
        if target.is_empty() {
            return None;
        }
        return Some(RemoteWorkspace {
            target: target.to_string(),
            port,
            path: path.to_string(),
        });
    }

    // OpenSSH's scp-like syntax. Avoid treating local absolute paths or relative
    // paths containing a slash before the colon as remote specs.
    let colon = s.find(':')?;
    if s.starts_with('/') || s[..colon].contains('/') || colon == 0 {
        return None;
    }
    let target = &s[..colon];
    let path = &s[colon + 1..];
    if target.is_empty() || path.is_empty() {
        return None;
    }
    Some(RemoteWorkspace {
        target: target.to_string(),
        port: None,
        path: path.to_string(),
    })
}

fn split_port(authority: &str) -> (&str, Option<u16>) {
    let Some(colon) = authority.rfind(':') else {
        return (authority, None);
    };
    let host_part = &authority[..colon];
    let port_part = &authority[colon + 1..];
    if host_part.is_empty() || port_part.is_empty() {
        return (authority, None);
    }
    match port_part.parse::<u16>() {
        Ok(port) => (host_part, Some(port)),
        Err(_) => (authority, None),
    }
}

pub fn remote_command_args(workspace: &RemoteWorkspace, script: &str) -> Vec<String> {
    let mut args = workspace.ssh_args();
    args.push(format!("sh -lc {}", shell_word(script)));
    args
}

pub fn shell_word(s: &str) -> String {
    if !s.is_empty()
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || "@%_+=:,./~-".contains(c))
    {
        return s.to_string();
    }
    format!("'{}'", s.replace('\'', "'\"'\"'"))
}

pub fn join_remote(base: &str, child: &str) -> String {
    format!(
        "{}/{}",
        base.trim_end_matches('/'),
        child.trim_start_matches('/')
    )
}

/// Where the CLIs' installers put their binaries. A non-interactive login
/// shell often skips the rc file that adds these.
const REMOTE_PATH_DIRS: &str =
    "$HOME/.local/bin:$HOME/.opencode/bin:$HOME/.grok/bin:$HOME/bin:/opt/homebrew/bin:/usr/local/bin";

/// The command that starts a runtime's CLI for a workspace, and the directory
/// that CLI should be told it is in.
///
/// A local workspace runs the binary directly with `env` applied. A Remote SSH
/// workspace runs the CLI installed (and signed in) on that host, over ssh's
/// stdio. `env` stays behind then: this Mac's PATH and control socket mean
/// nothing there, and its credentials must not leave it.
pub fn agent_command(
    bin: &str,
    args: &[String],
    cwd: &Path,
    env: Vec<(String, String)>,
) -> (tokio::process::Command, PathBuf) {
    let Some(remote) = parse_remote_workspace(&cwd.to_string_lossy()) else {
        let mut command = tokio::process::Command::new(bin);
        command.args(args).current_dir(cwd).envs(env);
        return (command, cwd.to_path_buf());
    };
    let argv: Vec<String> = std::iter::once(bin)
        .chain(args.iter().map(String::as_str))
        .map(shell_word)
        .collect();
    let script = format!(
        "export PATH=\"{REMOTE_PATH_DIRS}:$PATH\"; cd {} && exec {}",
        shell_word(&remote.path),
        argv.join(" ")
    );
    let mut command = tokio::process::Command::new("ssh");
    command
        // No terminal to type a password into: fail with ssh's own message.
        .args(["-T", "-o", "BatchMode=yes", "-o", "ServerAliveInterval=15"])
        .args(remote_command_args(&remote, &script));
    (command, PathBuf::from(remote.path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ssh_url_workspace() {
        assert_eq!(
            parse_remote_workspace("ssh://dev@example.com:2222/work/repo"),
            Some(RemoteWorkspace {
                target: "dev@example.com".into(),
                port: Some(2222),
                path: "/work/repo".into(),
            })
        );
    }

    #[test]
    fn parses_scp_like_workspace() {
        assert_eq!(
            parse_remote_workspace("devbox:/srv/repo"),
            Some(RemoteWorkspace {
                target: "devbox".into(),
                port: None,
                path: "/srv/repo".into(),
            })
        );
    }

    #[test]
    fn leaves_local_paths_alone() {
        assert_eq!(parse_remote_workspace("/Users/me/repo"), None);
        assert_eq!(parse_remote_workspace("relative/path:with-colon"), None);
        assert_eq!(parse_remote_workspace(r"C:\Users\me\repo"), None);
        assert_eq!(parse_remote_workspace("D:/work/repo"), None);
        assert_eq!(parse_remote_workspace("E:relative-to-drive"), None);
    }

    #[test]
    fn quotes_shell_words() {
        assert_eq!(shell_word("/tmp/repo"), "/tmp/repo");
        assert_eq!(shell_word("/tmp/my repo"), "'/tmp/my repo'");
        assert_eq!(shell_word("a'b"), "'a'\"'\"'b'");
    }
}
