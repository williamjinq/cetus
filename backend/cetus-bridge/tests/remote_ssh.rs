//! `agent_command` on a Remote SSH folder, with a stand-in `ssh` that runs the
//! remote script locally.
#![cfg(unix)]

use cetus_bridge::remote::agent_command;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;

const FAKE_SSH: &str = r#"#!/bin/sh
while :; do
  case "${1:-}" in
    -T) shift ;;
    -o|-p) shift 2 ;;
    *) break ;;
  esac
done
[ "$1" = "devbox" ] || exit 2
shift
exec /bin/sh -c "$*"
"#;

const FAKE_CLI: &str = r#"#!/bin/sh
printf '%s\n' "$PWD" "sock=${CETUS_SOCK:-none}" "$@"
cat
"#;

#[tokio::test]
async fn runs_the_cli_in_the_remote_folder_over_ssh_stdio() {
    let root = std::env::temp_dir().join(format!("cetus-ssh-{}", std::process::id()));
    let workspace = root.join("it's a repo");
    std::fs::create_dir_all(&workspace).unwrap();
    let workspace = workspace.canonicalize().unwrap();
    let cli = root.join("fake-cli");
    for (path, script) in [(root.join("ssh"), FAKE_SSH), (cli.clone(), FAKE_CLI)] {
        std::fs::write(&path, script).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    }

    let args = ["--model".to_string(), "a b; echo $HOME".to_string()];
    let (mut command, cwd) = agent_command(
        &cli.to_string_lossy(),
        &args,
        Path::new(&format!("devbox:{}", workspace.display())),
        vec![("CETUS_SOCK".into(), "/local/only.sock".into())],
    );
    assert_eq!(cwd, workspace);
    let path = std::env::var("PATH").unwrap_or_default();
    let mut child = command
        .env("PATH", format!("{}:{path}", root.display()))
        .env_remove("CETUS_SOCK")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    use tokio::io::AsyncWriteExt;
    let mut stdin = child.stdin.take().unwrap();
    stdin.write_all(b"hello over ssh").await.unwrap();
    drop(stdin);
    let output = child.wait_with_output().await.unwrap();
    let _ = std::fs::remove_dir_all(&root);

    let expected = format!(
        "{}\nsock=none\n--model\na b; echo $HOME\nhello over ssh",
        workspace.display()
    );
    assert_eq!(String::from_utf8_lossy(&output.stdout), expected);
}
