use super::*;

fn proc(pid: i32, ppid: i32, pgid: i32) -> Proc {
    Proc {
        pid,
        ppid,
        pgid,
        start: pid as u64,
    }
}

/// Cetus is pid 100, in group 100 with its agents.
fn table(procs: &[Proc]) -> Table {
    table_with_apps(procs, &[100])
}

fn table_with_apps(procs: &[Proc], apps: &[i32]) -> Table {
    Table::new(procs.to_vec(), 100, 100, |p| apps.contains(&p.pid))
}

fn tracking(p: &Proc) -> Tracked {
    let mut t = Tracked::default();
    t.add(p, 100);
    t
}

fn pids(t: &Tracked) -> Vec<i32> {
    let mut pids: Vec<i32> = t.procs.keys().copied().collect();
    pids.sort();
    pids
}

#[test]
fn takes_in_descendants_and_counts_jobs_by_group() {
    let agent = proc(200, 100, 100);
    let table = table(&[
        proc(100, 1, 100),
        agent,
        proc(201, 200, 100), // MCP server
        proc(300, 200, 300), // job
        proc(301, 300, 300),
        proc(400, 200, 400), // another
        proc(500, 100, 100), // someone else's agent
        proc(501, 500, 501),
    ]);
    let mut t = tracking(&agent);
    t.update(&table);
    assert_eq!(pids(&t), [200, 201, 300, 301, 400]);
    assert_eq!(t.jobs(&table, |_| false), 2);
    assert_eq!(t.jobs(&table, |leader| leader == 400), 1);
}

#[test]
fn a_job_is_known_by_its_group_once_its_parents_are_gone() {
    let agent = proc(200, 100, 100);
    let mut t = tracking(&agent);
    t.update(&table(&[proc(100, 1, 100), agent, proc(300, 200, 300)]));
    // The shell left a child that was never sampled under it.
    let later = table(&[proc(100, 1, 100), proc(310, 1, 300), proc(600, 1, 600)]);
    t.update(&later);
    assert_eq!(pids(&t), [310]);
    assert_eq!(t.jobs(&later, |_| false), 1);
}

#[test]
fn forgets_reused_pids_and_groups() {
    let agent = proc(200, 100, 100);
    let mut t = tracking(&agent);
    t.update(&table(&[proc(100, 1, 100), agent, proc(300, 200, 300)]));
    t.update(&table(&[proc(100, 1, 100)]));
    assert!(t.is_empty());
    let mut t = tracking(&agent);
    let stranger = Proc { start: 9, ..agent };
    t.update(&table(&[proc(100, 1, 100), stranger]));
    assert!(t.is_empty());
}

#[test]
fn leaves_opened_apps_and_cetus_alone() {
    let procs = [
        proc(50, 1, 50),
        proc(100, 50, 100),
        proc(200, 100, 100),
        proc(700, 1, 700), // an app
        proc(701, 700, 701),
        proc(702, 701, 702),
    ];
    let table = table_with_apps(&procs, &[100, 700]);
    let mut left: Vec<i32> = table.procs.keys().copied().collect();
    left.sort();
    assert_eq!(left, [200]);
}

#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use std::process::{Child, Command, Stdio};

    #[test]
    fn tells_apps_from_binaries_inside_frameworks() {
        assert!(sys::is_app_path(
            "/Applications/OrbStack.app/Contents/MacOS/OrbStack"
        ));
        assert!(!sys::is_app_path("/opt/homebrew/Cellar/python@3.14/3.14.4/Frameworks/Python.framework/Versions/3.14/Resources/Python.app/Contents/MacOS/Python"));
        assert!(!sys::is_app_path("/bin/cat"));
    }

    #[test]
    fn reads_the_marker_from_the_environment_only() {
        let args = |argc: i32, rest: &[u8]| [&argc.to_ne_bytes()[..], rest].concat();
        assert_eq!(
            sys::parse_marker(&args(
                2,
                b"/bin/x\0\0\0x\0-v\0A=1\0CETUS_CONVERSATION_ID=c1\0"
            )),
            Some("c1".into())
        );
        assert_eq!(
            sys::parse_marker(&args(2, b"/bin/x\0\0x\0CETUS_CONVERSATION_ID=c1\0A=1\0\0")),
            None
        );
        assert_eq!(sys::parse_marker(b"\x01"), None);
    }

    #[test]
    fn knows_claude_codes_git_wrapper() {
        assert!(sys::is_helper_command(
            b"/bin/sh\0-c\0exec 3<&0; \"$@\" & watcher=$!; (read -r _ <&3; kill 0) &\0sh\0git\0"
        ));
        assert!(!sys::is_helper_command(b"/bin/zsh\0-c\0pnpm dev\0"));
    }

    fn alive(pid: i32) -> bool {
        sys::table().unwrap().procs.contains_key(&pid)
    }

    fn wait_for<T>(mut f: impl FnMut() -> Option<T>) -> T {
        for _ in 0..200 {
            if let Some(v) = f() {
                return v;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        panic!("timed out");
    }

    fn sh(script: &str) -> Child {
        Command::new("/bin/bash")
            .args(["-c", script])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap()
    }

    fn seed(bg: &Background, id: &str, child: &Child) {
        let table = sys::table().unwrap();
        let mut inner = bg.inner.lock().unwrap();
        inner
            .conversations
            .entry(id.into())
            .or_default()
            .add(&table.procs[&(child.id() as i32)], table.own_pgid);
    }

    /// The incident this exists for: a system binary, orphaned, in its own
    /// group, with an environment macOS won't show. Ignoring SIGTERM as well.
    #[tokio::test]
    async fn stops_an_orphaned_system_binary() {
        let bg = Background::default();
        let mut agent = sh("set -m; (trap '' TERM; exec /bin/sleep 120) & read");
        seed(&bg, "orphan", &agent);
        let job = wait_for(|| {
            bg.observe();
            let table = sys::table()?;
            let inner = bg.inner.lock().unwrap();
            let t = inner.conversations.get("orphan")?;
            let job = t.live(&table).find(|p| p.pgid != table.own_pgid)?.pid;
            Some(job)
        });
        // Closes its stdin, which ends the `read` it is waiting in.
        agent.wait().unwrap();
        assert!(alive(job));
        assert_eq!(sys::marker(job), None);
        assert!(bg.busy().contains("orphan"));
        assert_eq!(bg.take("orphan").stop().await, 1);
        assert!(!alive(job));
        assert!(!bg.busy().contains("orphan"));
    }

    #[test]
    #[ignore = "run as a child process by the test below"]
    fn sleeper() {
        if std::env::var_os("CETUS_CONVERSATION_ID").is_some() {
            std::thread::sleep(Duration::from_secs(120));
        }
    }

    /// Nothing was observed, as after a restart of Cetus: only the marker is
    /// left to go by. A job of another conversation survives.
    #[tokio::test]
    async fn finds_marked_jobs_it_never_observed() {
        let start = |id: &str| {
            // Through a shell that exits, so launchd adopts the job.
            let status = Command::new("/bin/bash")
                .args(["-c", "set -m; \"$0\" --ignored --exact background::tests::macos::sleeper >/dev/null 2>&1 &"])
                .arg(std::env::current_exe().unwrap())
                .env("CETUS_CONVERSATION_ID", id)
                .status()
                .unwrap();
            assert!(status.success());
            wait_for(|| {
                let table = sys::table()?;
                let job = table
                    .procs
                    .values()
                    .find(|p| p.ppid == 1 && sys::marker(p.pid).as_deref() == Some(id));
                job.map(|p| p.pid)
            })
        };
        let (mine, other) = (start("marked-mine"), start("marked-other"));
        let bg = Background::default();
        assert!(bg.busy().contains("marked-mine"));
        assert_eq!(bg.take("marked-mine").stop().await, 1);
        assert!(!alive(mine));
        assert!(alive(other));
        assert_eq!(bg.take("marked-other").stop().await, 1);
    }

    #[tokio::test]
    async fn stopping_nothing_is_quick() {
        let started = std::time::Instant::now();
        assert_eq!(Background::default().take("nobody").stop().await, 0);
        assert!(started.elapsed() < Duration::from_secs(1));
    }
}
