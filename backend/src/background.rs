//! What a conversation's agent left running, so archiving can stop all of it.
//!
//! Killing the agent process alone orphans its background jobs: a dev server,
//! a watcher, or a runaway `cat` that fills the disk. Two things find them:
//!
//! - **Observation.** While agents run, the process table is sampled and each
//!   agent's descendants are recorded, with the process groups they lead. A job
//!   whose parent has exited is still known by its group. This is the only way
//!   to find orphaned system binaries: macOS hides their environment.
//! - **The marker.** Everything an agent starts inherits
//!   `CETUS_CONVERSATION_ID`, so jobs started before Cetus last restarted are
//!   found too (system binaries excepted, see above).
//!
//! Apps the agent opened (`open -a OrbStack`) inherit the marker as well, but
//! they belong to the user: they and everything they run are left alone.
//!
//! Agents share Cetus's own process group, and so do their MCP servers. Jobs
//! get groups of their own, which is what tells the two apart.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::Duration;

/// How often the table is sampled while an agent is live.
const OBSERVE_LIVE: Duration = Duration::from_secs(1);
/// And while only leftovers (or nothing) are being tracked.
const OBSERVE_IDLE: Duration = Duration::from_secs(5);
/// What jobs get to exit on SIGTERM before SIGKILL.
const GRACE: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Proc {
    pid: i32,
    ppid: i32,
    pgid: i32,
    /// Start time in microseconds. With the pid, identifies one process.
    start: u64,
}

/// A sample of the process table, minus what must never be stopped.
struct Table {
    own_pid: i32,
    own_pgid: i32,
    procs: HashMap<i32, Proc>,
}

impl Table {
    /// `is_app` says whether a process is an app the user has open.
    fn new(all: Vec<Proc>, own_pid: i32, own_pgid: i32, is_app: impl Fn(&Proc) -> bool) -> Self {
        let mut procs: HashMap<i32, Proc> = all.into_iter().map(|p| (p.pid, p)).collect();
        let mut spared: HashSet<i32> = procs
            .values()
            .filter(|p| p.pid != own_pid && is_app(p))
            .map(|p| p.pid)
            .collect();
        // What an app runs is part of it. Stops at Cetus: it is an app too, and
        // every agent is its child.
        loop {
            let more: Vec<i32> = procs
                .values()
                .filter(|p| p.pid != own_pid && !spared.contains(&p.pid))
                .filter(|p| spared.contains(&p.ppid))
                .map(|p| p.pid)
                .collect();
            if more.is_empty() {
                break;
            }
            spared.extend(more);
        }
        // Cetus and whatever launched it (a dev terminal, or another agent).
        let mut pid = own_pid;
        while pid > 1 && spared.insert(pid) {
            pid = procs.get(&pid).map_or(0, |p| p.ppid);
        }
        procs.retain(|pid, _| *pid > 1 && !spared.contains(pid));
        Self {
            own_pid,
            own_pgid,
            procs,
        }
    }
}

/// The processes known to belong to one conversation.
#[derive(Debug, Default, Clone)]
struct Tracked {
    /// pid → start time.
    procs: HashMap<i32, u64>,
    groups: HashSet<i32>,
}

impl Tracked {
    fn add(&mut self, p: &Proc, own_pgid: i32) {
        self.procs.insert(p.pid, p.start);
        if p.pgid != own_pgid && p.pgid > 1 {
            self.groups.insert(p.pgid);
        }
    }

    /// Forget what has exited, then take in new children and group members.
    fn update(&mut self, table: &Table) {
        self.procs
            .retain(|pid, start| table.procs.get(pid).is_some_and(|p| p.start == *start));
        // An empty group's id is free for reuse by strangers.
        self.groups
            .retain(|g| table.procs.values().any(|p| p.pgid == *g));
        loop {
            let more: Vec<Proc> = table
                .procs
                .values()
                .filter(|p| !self.procs.contains_key(&p.pid))
                .filter(|p| self.procs.contains_key(&p.ppid) || self.groups.contains(&p.pgid))
                .copied()
                .collect();
            if more.is_empty() {
                return;
            }
            for p in &more {
                self.add(p, table.own_pgid);
            }
        }
    }

    fn is_empty(&self) -> bool {
        self.procs.is_empty() && self.groups.is_empty()
    }

    fn live<'a>(&'a self, table: &'a Table) -> impl Iterator<Item = &'a Proc> {
        self.procs.keys().filter_map(|pid| table.procs.get(pid))
    }

    /// Background jobs still running, one per process group. Groups the agent
    /// started for itself (`is_helper`, given the leader's pid) don't count.
    fn jobs(&self, table: &Table, is_helper: impl Fn(i32) -> bool) -> usize {
        self.live(table)
            .filter(|p| p.pgid != table.own_pgid)
            .map(|p| p.pgid)
            .collect::<HashSet<_>>()
            .into_iter()
            .filter(|group| !is_helper(*group))
            .count()
    }
}

#[derive(Default)]
struct Inner {
    conversations: HashMap<String, Tracked>,
    /// Marker of each direct child of ours, read once per process.
    children: HashMap<(i32, u64), Option<String>>,
}

#[derive(Default)]
pub struct Background {
    inner: Mutex<Inner>,
}

impl Background {
    /// Record what every live agent is running.
    fn observe(&self) {
        let Some(table) = sys::table() else { return };
        self.observe_table(&table);
    }

    fn observe_table(&self, table: &Table) {
        let inner = &mut *self.inner.lock().unwrap();
        inner
            .children
            .retain(|(pid, start), _| table.procs.get(pid).is_some_and(|p| p.start == *start));
        for p in table.procs.values().filter(|p| p.ppid == table.own_pid) {
            let marker = inner
                .children
                .entry((p.pid, p.start))
                .or_insert_with(|| sys::marker(p.pid));
            if let Some(id) = marker {
                let tracked = inner.conversations.entry(id.clone()).or_default();
                tracked.add(p, table.own_pgid);
            }
        }
        for tracked in inner.conversations.values_mut() {
            tracked.update(table);
        }
        inner.conversations.retain(|_, t| !t.is_empty());
    }

    /// [`Self::observe`], plus every marked process wherever it now lives.
    fn observe_all(&self) -> Option<Table> {
        let table = sys::table()?;
        {
            let inner = &mut *self.inner.lock().unwrap();
            for p in table.procs.values() {
                if let Some(id) = sys::marker(p.pid) {
                    let tracked = inner.conversations.entry(id).or_default();
                    tracked.add(p, table.own_pgid);
                }
            }
        }
        self.observe_table(&table);
        Some(table)
    }

    /// Conversations with a background job still running.
    pub fn busy(&self) -> HashSet<String> {
        let Some(table) = self.observe_all() else {
            return HashSet::new();
        };
        let inner = self.inner.lock().unwrap();
        inner
            .conversations
            .iter()
            .filter(|(_, t)| t.jobs(&table, sys::is_helper) > 0)
            .map(|(id, _)| id.clone())
            .collect()
    }

    /// Take what the conversation is running now. Call before shutting its
    /// agent down, while the tree is still connected.
    pub fn take(&self, conversation_id: &str) -> Leftovers {
        let table = self.observe_all();
        // Removed, so an agent started while these stop isn't mixed in.
        let tracked = self
            .inner
            .lock()
            .unwrap()
            .conversations
            .remove(conversation_id)
            .unwrap_or_default();
        let jobs = table.map_or(0, |t| tracked.jobs(&t, sys::is_helper));
        Leftovers { tracked, jobs }
    }

    fn is_idle(&self) -> bool {
        self.inner.lock().unwrap().conversations.is_empty()
    }
}

/// A conversation's processes, on their way out.
pub struct Leftovers {
    tracked: Tracked,
    jobs: usize,
}

impl Leftovers {
    /// Ask everything to exit, then insist. Returns how many background jobs
    /// were stopped.
    pub async fn stop(mut self) -> usize {
        let mut asked: HashSet<(i32, u64)> = HashSet::new();
        let deadline = tokio::time::Instant::now() + GRACE;
        while tokio::time::Instant::now() < deadline {
            let Some(table) = sys::table() else { return 0 };
            self.tracked.update(&table);
            if self.tracked.is_empty() {
                return self.jobs;
            }
            for p in self.tracked.live(&table) {
                // Our own children are agents; their sessions shut them down
                // and settle the turn.
                if p.ppid != table.own_pid && asked.insert((p.pid, p.start)) {
                    sys::signal(p, sys::TERM);
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        // Repeated, for anything forked while the table was being read.
        for _ in 0..20 {
            let Some(table) = sys::table() else { break };
            self.tracked.update(&table);
            if self.tracked.is_empty() {
                return self.jobs;
            }
            for p in self.tracked.live(&table) {
                sys::signal(p, sys::KILL);
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        tracing::warn!(
            "background: {} processes outlived SIGKILL",
            self.tracked.procs.len()
        );
        self.jobs
    }
}

/// Keep [`Background`] up to date for as long as the app runs.
pub fn spawn_observer(handle: host::AppHandle) {
    use host::Manager as _;
    host::async_runtime::spawn(async move {
        loop {
            let state = handle.state::<crate::AppState>();
            let live = state.has_cli_sessions();
            if live || !state.background.is_idle() {
                state.background.observe();
            }
            tokio::time::sleep(if live { OBSERVE_LIVE } else { OBSERVE_IDLE }).await;
        }
    });
}

#[cfg(target_os = "macos")]
mod sys {
    use super::{Proc, Table};
    use std::ffi::c_void;

    pub const TERM: i32 = libc::SIGTERM;
    pub const KILL: i32 = libc::SIGKILL;
    const MARKER: &[u8] = b"CETUS_CONVERSATION_ID=";

    pub fn table() -> Option<Table> {
        // SAFETY: plain getters.
        let (own_pid, own_pgid) = unsafe { (libc::getpid(), libc::getpgrp()) };
        let all: Vec<Proc> = pids()?.into_iter().filter_map(info).collect();
        Some(Table::new(all, own_pid, own_pgid, is_app))
    }

    fn pids() -> Option<Vec<i32>> {
        // SAFETY: a null buffer asks for the count; the second call is given
        // the buffer's real size in bytes.
        unsafe {
            let count = libc::proc_listallpids(std::ptr::null_mut(), 0);
            if count <= 0 {
                return None;
            }
            // Room for what starts between the two calls.
            let mut pids = vec![0i32; count as usize + 256];
            let bytes = std::mem::size_of_val(pids.as_slice()) as i32;
            let count = libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes);
            if count <= 0 {
                return None;
            }
            pids.truncate(count as usize);
            Some(pids)
        }
    }

    /// `None` for other users' processes, which couldn't be stopped anyway,
    /// and for ones that have exited.
    fn info(pid: i32) -> Option<Proc> {
        // SAFETY: proc_bsdinfo is plain data and `size` is its real size.
        let info = unsafe {
            let mut info: libc::proc_bsdinfo = std::mem::zeroed();
            let size = std::mem::size_of::<libc::proc_bsdinfo>() as i32;
            let read = libc::proc_pidinfo(
                pid,
                libc::PROC_PIDTBSDINFO,
                0,
                (&mut info as *mut libc::proc_bsdinfo).cast::<c_void>(),
                size,
            );
            if read != size {
                return None;
            }
            info
        };
        (info.pbi_status != libc::SZOMB).then_some(Proc {
            pid,
            ppid: info.pbi_ppid as i32,
            pgid: info.pbi_pgid as i32,
            start: info.pbi_start_tvsec * 1_000_000 + info.pbi_start_tvusec,
        })
    }

    /// Launched through LaunchServices: launchd's child, leading its own group.
    /// An app binary a job merely runs (Homebrew's Python is one) is not.
    fn is_app(p: &Proc) -> bool {
        p.ppid == 1 && p.pgid == p.pid && path(p.pid).is_some_and(|p| is_app_path(&p))
    }

    pub fn is_app_path(path: &str) -> bool {
        path.split_once(".app/Contents/")
            .is_some_and(|(bundle, _)| !bundle.contains(".framework/"))
    }

    fn path(pid: i32) -> Option<String> {
        let mut buf = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
        // SAFETY: the buffer's real size is passed.
        let len = unsafe { libc::proc_pidpath(pid, buf.as_mut_ptr().cast(), buf.len() as u32) };
        (len > 0).then(|| String::from_utf8_lossy(&buf[..len as usize]).into_owned())
    }

    /// The conversation a process was started for, from its environment.
    pub fn marker(pid: i32) -> Option<String> {
        parse_marker(&args_and_env(pid)?)
    }

    /// Claude Code's own git calls (plugin updates) run in a group of their
    /// own under this wrapper, and can hang for hours. Were they to count,
    /// idle chats would look busy and never auto-archive.
    pub fn is_helper(leader: i32) -> bool {
        args_and_env(leader).is_some_and(|buf| is_helper_command(&buf))
    }

    pub fn is_helper_command(buf: &[u8]) -> bool {
        const WRAPPER: &[u8] = b"exec 3<&0; \"$@\" & watcher=$!;";
        buf.windows(WRAPPER.len()).any(|w| w == WRAPPER)
    }

    fn args_and_env(pid: i32) -> Option<Vec<u8>> {
        let mut mib = [libc::CTL_KERN, libc::KERN_PROCARGS2, pid];
        let mut size = 0usize;
        // SAFETY: a null buffer asks for the size; the second call is given
        // the buffer's real size.
        unsafe {
            let mut read = |buf: *mut c_void, size: &mut usize| {
                libc::sysctl(mib.as_mut_ptr(), 3, buf, size, std::ptr::null_mut(), 0)
            };
            if read(std::ptr::null_mut(), &mut size) != 0 || size == 0 {
                return None;
            }
            let mut buf = vec![0u8; size];
            if read(buf.as_mut_ptr().cast(), &mut size) != 0 {
                return None;
            }
            buf.truncate(size);
            Some(buf)
        }
    }

    /// Layout: argc, executable path, NUL padding, argv, environment. The
    /// arguments are skipped: a command that mentions the marker isn't marked.
    pub fn parse_marker(buf: &[u8]) -> Option<String> {
        let argc = i32::from_ne_bytes(buf.get(..4)?.try_into().ok()?);
        let rest = &buf[4..];
        let path_end = rest.iter().position(|b| *b == 0)?;
        let rest = &rest[path_end..];
        let args = rest.iter().position(|b| *b != 0)?;
        rest[args..]
            .split(|b| *b == 0)
            .skip(usize::try_from(argc).ok()?)
            .find_map(|var| var.strip_prefix(MARKER))
            .filter(|id| !id.is_empty())
            .map(|id| String::from_utf8_lossy(id).into_owned())
    }

    pub fn signal(p: &Proc, signal: i32) {
        // Checked again right before, so a reused pid is never signalled.
        if info(p.pid).is_some_and(|now| now.start == p.start) {
            // SAFETY: a positive pid above 1: exactly one process.
            unsafe { libc::kill(p.pid, signal) };
        }
    }
}

/// Only macOS is implemented. Elsewhere archiving ends the agent alone.
#[cfg(not(target_os = "macos"))]
mod sys {
    use super::{Proc, Table};

    pub const TERM: i32 = 15;
    pub const KILL: i32 = 9;

    pub fn table() -> Option<Table> {
        None
    }

    pub fn marker(_pid: i32) -> Option<String> {
        None
    }

    pub fn is_helper(_leader: i32) -> bool {
        false
    }

    pub fn signal(_p: &Proc, _signal: i32) {}
}

#[cfg(test)]
#[path = "background_tests.rs"]
mod tests;
