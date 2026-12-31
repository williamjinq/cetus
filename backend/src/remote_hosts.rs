//! This Mac as a *client* of other Macs' Cetus — the desktop counterpart of
//! the iOS app. Another Mac turns on Remote and hands over its pairing link
//! (`cetus://pair#…`, see `remote_secure.rs`); we pair once with the one-time
//! secret, keep the device token, and from then on hold one end-to-end
//! encrypted session per paired Mac.
//!
//! Each host can be reached several ways. We race them, preferring the
//! fastest path:
//! - `lan`: the host's own socket on the local network (`ws://name.local:17383`),
//! - `direct`: its Tailscale Serve URL,
//! - `relay`: the Cloudflare relay, which always works but adds a hop.
//!
//! LAN/Tailscale get a head start; while a session rides the relay we keep
//! probing the direct paths and move over when one answers.
//!
//! The frontend talks to a host through [`remote_hosts_rpc`] (the same JSON
//! methods the phone uses, see `remote::rpc`) and hears its pushes on the
//! `remote-host-event` channel — deliberately not `app-event`, so a remote
//! Mac's chats are never re-forwarded to this Mac's own phones. Ids are
//! namespaced on the frontend (`src/lib/remote-hosts.ts`).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use futures_util::{future::BoxFuture, FutureExt, SinkExt, StreamExt};
use host::{AppHandle, Emitter, Manager};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::{mpsc, oneshot, Notify};
use tokio_tungstenite::tungstenite::Message;

use crate::remote_secure::{
    encode_json, inflate, FLAG_DEFLATE, FLAG_LAST, MAX_MESSAGE, NOISE_MAX, NOISE_PARAMS, PROLOGUE,
};
use crate::AppState;

const HOSTS_SETTING: &str = "remote.hosts";
const CACHE_SETTING: &str = "remote.hosts.cache";
const DEVICE_ID_SETTING: &str = "remote.client.device_id";

/// Direct paths get this long before the relay attempt starts.
const DIRECT_HEAD_START: Duration = Duration::from_millis(1200);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(12);
const LAN_TIMEOUT: Duration = Duration::from_secs(3);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(90);
const PING_EVERY: Duration = Duration::from_secs(15);
/// No frame (data or pong) for this long → the link is dead.
const DEAD_AFTER: Duration = Duration::from_secs(40);
const UPGRADE_EVERY: Duration = Duration::from_secs(45);
const MAX_BACKOFF: Duration = Duration::from_secs(30);
const HANDSHAKE_REFUSED: &str =
    "The other Mac refused the secure handshake. Its key may have changed; pair it again.";

/// Responses we keep so a host's chats still render while it is offline.
const CACHED_METHODS: &[&str] = &["conversations.list", "workspaces.list", "host.info"];

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;
const B64URL: base64::engine::GeneralPurpose = base64::engine::general_purpose::URL_SAFE_NO_PAD;

type Ws =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

// ── Records ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HostRecord {
    /// The host's server id (its relay room).
    id: String,
    name: String,
    /// Its static Noise key, pinned at pairing.
    pk: String,
    relay: String,
    #[serde(default)]
    direct: Option<String>,
    #[serde(default)]
    lan: Vec<String>,
    token: String,
    paired_at: i64,
    #[serde(default)]
    last_seen_at: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Via {
    Lan,
    Tailscale,
    Relay,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub id: String,
    pub name: String,
    /// "connecting" | "online" | "offline" | "unpaired"
    pub status: String,
    pub via: Option<Via>,
    pub error: Option<String>,
    pub paired_at: i64,
    pub last_seen_at: i64,
    /// Round trip of the last ping, ms.
    pub latency_ms: Option<u64>,
}

#[derive(Debug, Clone)]
struct Status {
    state: &'static str,
    via: Option<Via>,
    error: Option<String>,
    latency_ms: Option<u64>,
}

impl Default for Status {
    fn default() -> Self {
        Self {
            state: "connecting",
            via: None,
            error: None,
            latency_ms: None,
        }
    }
}

struct Request {
    method: String,
    params: Value,
    reply: oneshot::Sender<Result<Value, String>>,
}

struct Live {
    tx: mpsc::Sender<Request>,
    kick: Arc<Notify>,
    task: host::async_runtime::JoinHandle<()>,
}

pub struct RemoteHosts {
    device_id: String,
    hosts: Mutex<Vec<HostRecord>>,
    status: Mutex<HashMap<String, Status>>,
    live: Mutex<HashMap<String, Live>>,
    cache: Mutex<serde_json::Map<String, Value>>,
}

impl RemoteHosts {
    pub fn load(store: &crate::store::Store) -> Self {
        let get = |k: &str| {
            store
                .get_setting(k)
                .ok()
                .flatten()
                .filter(|v| !v.is_empty())
        };
        let device_id = get(DEVICE_ID_SETTING).unwrap_or_else(|| {
            let v = format!("mac-{}", uuid::Uuid::new_v4().simple());
            let _ = store.set_setting(DEVICE_ID_SETTING, &v);
            v
        });
        let hosts = get(HOSTS_SETTING)
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or_default();
        let cache = get(CACHE_SETTING)
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or_default();
        Self {
            device_id,
            hosts: Mutex::new(hosts),
            status: Mutex::new(HashMap::new()),
            live: Mutex::new(HashMap::new()),
            cache: Mutex::new(cache),
        }
    }

    fn record(&self, id: &str) -> Option<HostRecord> {
        self.hosts
            .lock()
            .unwrap()
            .iter()
            .find(|h| h.id == id)
            .cloned()
    }

    fn save(&self, store: &crate::store::Store) {
        let json = serde_json::to_string(&*self.hosts.lock().unwrap()).unwrap_or_default();
        let _ = store.set_setting(HOSTS_SETTING, &json);
    }

    fn update(&self, store: &crate::store::Store, id: &str, f: impl FnOnce(&mut HostRecord)) {
        {
            let mut hosts = self.hosts.lock().unwrap();
            let Some(h) = hosts.iter_mut().find(|h| h.id == id) else {
                return;
            };
            f(h);
        }
        self.save(store);
    }

    fn infos(&self) -> Vec<HostInfo> {
        let status = self.status.lock().unwrap();
        self.hosts
            .lock()
            .unwrap()
            .iter()
            .map(|h| {
                let s = status.get(&h.id).cloned().unwrap_or_default();
                HostInfo {
                    id: h.id.clone(),
                    name: h.name.clone(),
                    status: s.state.to_string(),
                    via: s.via,
                    error: s.error,
                    paired_at: h.paired_at,
                    last_seen_at: h.last_seen_at,
                    latency_ms: s.latency_ms,
                }
            })
            .collect()
    }

    fn cache_key(id: &str, method: &str) -> String {
        format!("{id}|{method}")
    }

    fn cached(&self, id: &str, method: &str) -> Option<Value> {
        self.cache
            .lock()
            .unwrap()
            .get(&Self::cache_key(id, method))
            .cloned()
    }

    fn put_cache(&self, store: &crate::store::Store, id: &str, method: &str, value: &Value) {
        let json = {
            let mut cache = self.cache.lock().unwrap();
            cache.insert(Self::cache_key(id, method), value.clone());
            cache.insert(
                Self::cache_key(id, &format!("{method}|at")),
                json!(chrono::Utc::now().timestamp_millis()),
            );
            Value::Object(cache.clone()).to_string()
        };
        let _ = store.set_setting(CACHE_SETTING, &json);
    }

    fn drop_cache(&self, store: &crate::store::Store, id: &str) {
        let json = {
            let mut cache = self.cache.lock().unwrap();
            let prefix = format!("{id}|");
            cache.retain(|k, _| !k.starts_with(&prefix));
            Value::Object(cache.clone()).to_string()
        };
        let _ = store.set_setting(CACHE_SETTING, &json);
    }
}

fn set_status(app: &AppHandle, id: &str, f: impl FnOnce(&mut Status)) {
    let hosts = app.state::<Arc<RemoteHosts>>();
    let changed = {
        let mut status = hosts.status.lock().unwrap();
        let entry = status.entry(id.to_string()).or_default();
        let before = (entry.state, entry.via, entry.error.clone());
        f(entry);
        before != (entry.state, entry.via, entry.error.clone())
    };
    if changed {
        let _ = app.emit("remote-hosts-changed", hosts.infos());
    }
}

// ── Startup + commands ─────────────────────────────────────────────────────

pub fn initialize(app: AppHandle) {
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    let ids: Vec<String> = hosts
        .hosts
        .lock()
        .unwrap()
        .iter()
        .map(|h| h.id.clone())
        .collect();
    for id in ids {
        start(&app, &hosts, &id);
    }
}

fn start(app: &AppHandle, hosts: &Arc<RemoteHosts>, id: &str) {
    let mut live = hosts.live.lock().unwrap();
    if live.contains_key(id) {
        return;
    }
    let (tx, rx) = mpsc::channel::<Request>(64);
    let kick = Arc::new(Notify::new());
    let task = host::async_runtime::spawn(run_host(app.clone(), id.to_string(), rx, kick.clone()));
    live.insert(id.to_string(), Live { tx, kick, task });
}

#[host::command]
pub async fn remote_hosts_list(app: AppHandle) -> Result<Vec<HostInfo>, String> {
    Ok(app.state::<Arc<RemoteHosts>>().infos())
}

/// Pair with another Mac from its `cetus://pair#…` link.
#[host::command]
pub async fn remote_hosts_pair(app: AppHandle, link: String) -> Result<HostInfo, String> {
    let offer = parse_offer(&link)?;
    // Paired by hand: welcome it back into the circle if it was forgotten.
    crate::remote_mesh::revive_host(&app, &offer.sid);
    pair_link(&app, &link).await
}

/// The server id in a pairing link, if it is one.
pub(crate) fn link_server_id(link: &str) -> Result<String, String> {
    parse_offer(link).map(|o| o.sid)
}

/// Pairs with the Mac behind `link` (by hand, or as the iPhone introduces it).
pub(crate) async fn pair_link(app: &AppHandle, link: &str) -> Result<HostInfo, String> {
    let app = app.clone();
    let offer = parse_offer(link)?;
    let own = own_server_id(&app);
    if offer.sid == own {
        return Err("That's this Mac's own pairing link. Open it on your other Mac.".into());
    }
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    let mut record = HostRecord {
        id: offer.sid.clone(),
        name: offer.name.clone().unwrap_or_else(|| "Mac".into()),
        pk: offer.pk.clone(),
        relay: offer.relay.clone(),
        direct: offer.direct.clone(),
        lan: offer.lan.clone(),
        token: String::new(),
        paired_at: chrono::Utc::now().timestamp_millis(),
        last_seen_at: 0,
    };
    let (mut conn, _) = connect_any(&record, Candidates::All).await?;
    let hello = hello_params(&hosts.device_id, &own, Auth::Pair(&offer.ps));
    let reply = conn.call("hello", hello).await?;
    let token = reply["deviceToken"]
        .as_str()
        .filter(|t| !t.is_empty())
        .ok_or("The other Mac didn't issue a device token.")?
        .to_string();
    record.token = token;
    record.last_seen_at = chrono::Utc::now().timestamp_millis();
    if let Some(name) = reply["macName"].as_str().filter(|s| !s.is_empty()) {
        record.name = name.to_string();
    }
    if let Some(lan) = reply["lan"].as_array() {
        record.lan = lan
            .iter()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect();
    }
    conn.close().await;
    {
        let state = app.state::<AppState>();
        // Re-pairing the same Mac replaces its record (and session).
        stop(&hosts, &record.id);
        let mut list = hosts.hosts.lock().unwrap();
        list.retain(|h| h.id != record.id);
        list.push(record.clone());
        drop(list);
        hosts.save(&state.store);
    }
    hosts.status.lock().unwrap().remove(&record.id);
    start(&app, &hosts, &record.id);
    let _ = app.emit("remote-hosts-changed", hosts.infos());
    hosts
        .infos()
        .into_iter()
        .find(|h| h.id == record.id)
        .ok_or_else(|| "pairing lost".into())
}

#[host::command]
pub async fn remote_hosts_remove(app: AppHandle, id: String) -> Result<Vec<HostInfo>, String> {
    forget_self_on(&app, &id).await;
    // Forget it across the circle too, or the iPhone would link it back in.
    crate::remote_mesh::forget_host(&app, &id);
    drop_host(&app, &id);
    Ok(app.state::<Arc<RemoteHosts>>().infos())
}

/// Best effort: ask a paired Mac to drop our device record.
async fn forget_self_on(app: &AppHandle, id: &str) {
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    let tx = hosts.live.lock().unwrap().get(id).map(|l| l.tx.clone());
    if let Some(tx) = tx {
        let (reply, rx) = oneshot::channel();
        let ok = tx
            .send(Request {
                method: "devices.forgetSelf".into(),
                params: Value::Null,
                reply,
            })
            .await
            .is_ok();
        if ok {
            let _ = tokio::time::timeout(Duration::from_secs(3), rx).await;
        }
    }
}

/// Removes a paired Mac's record and session. Returns whether it was there.
pub(crate) fn drop_host(app: &AppHandle, id: &str) -> bool {
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    stop(&hosts, id);
    let state = app.state::<AppState>();
    let existed = {
        let mut list = hosts.hosts.lock().unwrap();
        let before = list.len();
        list.retain(|h| h.id != id);
        list.len() != before
    };
    if !existed {
        return false;
    }
    hosts.save(&state.store);
    hosts.drop_cache(&state.store, id);
    hosts.status.lock().unwrap().remove(id);
    let _ = app.emit("remote-hosts-changed", hosts.infos());
    true
}

/// Paired Macs and their link state ("online", "offline", "unpaired", …).
pub(crate) fn link_states(app: &AppHandle) -> Vec<(String, String)> {
    app.state::<Arc<RemoteHosts>>()
        .infos()
        .into_iter()
        .map(|h| (h.id, h.status))
        .collect()
}

/// This Mac's id as a client of other Macs.
pub(crate) fn client_device_id(app: &AppHandle) -> String {
    app.state::<Arc<RemoteHosts>>().device_id.clone()
}

fn own_server_id(app: &AppHandle) -> String {
    app.state::<Arc<crate::remote_secure::SecureState>>()
        .server_id
        .clone()
}

/// One request to a paired Mac over its live session.
pub(crate) async fn call(
    app: &AppHandle,
    id: &str,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let tx = app
        .state::<Arc<RemoteHosts>>()
        .live
        .lock()
        .unwrap()
        .get(id)
        .map(|l| l.tx.clone())
        .ok_or("offline")?;
    let (reply, rx) = oneshot::channel();
    tx.send(Request {
        method: method.into(),
        params,
        reply,
    })
    .await
    .map_err(|_| "offline".to_string())?;
    match tokio::time::timeout(REQUEST_TIMEOUT, rx).await {
        Ok(Ok(r)) => r,
        _ => Err("offline".into()),
    }
}

/// Paired Macs as a one-off question should see them: one being redialled
/// after a failed attempt is offline, not about to connect.
pub(crate) fn infos(app: &AppHandle) -> Vec<HostInfo> {
    let mut infos = app.state::<Arc<RemoteHosts>>().infos();
    for h in &mut infos {
        settle(h);
    }
    infos
}

fn settle(h: &mut HostInfo) {
    if h.status == "connecting" && h.error.is_some() {
        h.status = "offline".into();
    }
}

/// One request to a paired Mac that is online, with errors that name it.
pub(crate) async fn ask(
    app: &AppHandle,
    host: &HostInfo,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    if host.status != "online" {
        return Err(match host.status.as_str() {
            "connecting" => format!("{} is not connected yet; try again shortly.", host.name),
            "unpaired" => format!("{} is no longer paired with this Mac.", host.name),
            _ => format!("{} is offline.", host.name),
        });
    }
    call(app, &host.id, method, params).await.map_err(|e| {
        if e == "offline" {
            format!("{} didn't answer.", host.name)
        } else {
            e
        }
    })
}

/// A paired Mac's chats. When it can't be asked, the list it last gave, with
/// when that was (0 = unknown, saved by an older version).
pub(crate) async fn list_conversations(
    app: &AppHandle,
    host: &HostInfo,
) -> Result<(Value, Option<i64>), String> {
    const METHOD: &str = "conversations.list";
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    match ask(app, host, METHOD, json!({ "archived": false })).await {
        Ok(rows) => {
            hosts.put_cache(&app.state::<AppState>().store, &host.id, METHOD, &rows);
            Ok((rows, None))
        }
        Err(e) => {
            let at = hosts
                .cached(&host.id, &format!("{METHOD}|at"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            hosts
                .cached(&host.id, METHOD)
                .map(|rows| (rows, Some(at)))
                .ok_or(e)
        }
    }
}

/// Fire-and-forget to every paired Mac that is online right now.
pub(crate) fn notify_all(app: &AppHandle, method: &str, params: Value) {
    let ids: Vec<String> = link_states(app)
        .into_iter()
        .filter(|(_, s)| s == "online")
        .map(|(id, _)| id)
        .collect();
    for id in ids {
        let app = app.clone();
        let method = method.to_string();
        let params = params.clone();
        host::async_runtime::spawn(async move {
            if let Err(e) = call(&app, &id, &method, params).await {
                tracing::debug!("remote host {id}: {method} failed: {e}");
            }
        });
    }
}

#[host::command]
pub async fn remote_hosts_reconnect(app: AppHandle, id: String) -> Result<(), String> {
    let hosts = app.state::<Arc<RemoteHosts>>();
    if let Some(l) = hosts.live.lock().unwrap().get(&id) {
        l.kick.notify_one();
    }
    Ok(())
}

/// One request to a paired Mac. List-type reads fall back to the last
/// answer while the host is offline, so its chats still render.
#[host::command]
pub async fn remote_hosts_rpc(
    app: AppHandle,
    host_id: String,
    method: String,
    params: Option<Value>,
) -> Result<Value, String> {
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    let params = params.unwrap_or(Value::Null);
    let cacheable = CACHED_METHODS.contains(&method.as_str())
        && params.get("archived").and_then(Value::as_bool) != Some(true);
    let name = hosts
        .record(&host_id)
        .map(|h| h.name)
        .ok_or_else(|| "That Mac is no longer paired.".to_string())?;
    let online = hosts
        .status
        .lock()
        .unwrap()
        .get(&host_id)
        .is_some_and(|s| s.state == "online");
    let tx = hosts
        .live
        .lock()
        .unwrap()
        .get(&host_id)
        .map(|l| l.tx.clone());
    let offline = || format!("{name} is offline.");
    let result = match (online, tx) {
        (true, Some(tx)) => {
            let (reply, rx) = oneshot::channel();
            tx.send(Request {
                method: method.clone(),
                params,
                reply,
            })
            .await
            .map_err(|_| offline())?;
            match tokio::time::timeout(REQUEST_TIMEOUT, rx).await {
                Ok(Ok(r)) => r,
                Ok(Err(_)) => Err(offline()),
                Err(_) => Err(format!("{name} didn't answer in time.")),
            }
        }
        _ => Err(offline()),
    };
    match result {
        Ok(value) => {
            if cacheable {
                hosts.put_cache(&app.state::<AppState>().store, &host_id, &method, &value);
            }
            Ok(value)
        }
        Err(e) if cacheable => hosts.cached(&host_id, &method).ok_or(e),
        Err(e) => Err(e),
    }
}

// ── Files on another Mac ───────────────────────────────────────────────────

const FILES_DIR: &str = "remote-files";
/// The copies are only a cache; the oldest go once they pass this.
const FILES_MAX: u64 = 300 << 20;
/// A file may change on the other Mac; a delivered snapshot never does.
const FILES_FRESH: Duration = Duration::from_secs(5 * 60);

/// `rh:<host>:<path>` → (host, path), as `remote-hosts.ts` writes it.
fn parse_ref(path: &str) -> Option<(&str, &str)> {
    let (id, local) = path.strip_prefix("rh:")?.split_once(':')?;
    let hex = id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit());
    (hex && !local.is_empty()).then_some((id, local))
}

/// Where the copy of a remote file lives. It keeps the file's own name, which
/// is what "Save image" and the app it opens in will show.
fn copy_path(root: &std::path::Path, id: &str, local: &str, preview: bool) -> std::path::PathBuf {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(format!("{id}\n{local}\n{preview}").as_bytes());
    let key: String = digest[..12].iter().map(|b| format!("{b:02x}")).collect();
    let name = std::path::Path::new(local)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "file".into());
    // A preview is always a JPEG, whatever the original was.
    let name = if preview { "preview.jpg".into() } else { name };
    root.join(key).join(name)
}

fn is_fresh(copy: &std::path::Path, local: &str) -> bool {
    let Ok(meta) = std::fs::metadata(copy) else {
        return false;
    };
    local.contains("/runtime-artifacts/")
        || meta
            .modified()
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age < FILES_FRESH)
}

/// Drops the oldest copies until the rest fit in `max`; never `keep`.
fn prune_copies(root: &std::path::Path, keep: &std::path::Path, max: u64) {
    let Ok(dirs) = std::fs::read_dir(root) else {
        return;
    };
    let mut copies: Vec<_> = dirs
        .flatten()
        .filter_map(|d| {
            let file = std::fs::read_dir(d.path()).ok()?.flatten().next()?;
            let meta = file.metadata().ok()?;
            Some((meta.modified().ok()?, meta.len(), d.path()))
        })
        .collect();
    let mut total: u64 = copies.iter().map(|c| c.1).sum();
    copies.sort();
    for (_, len, dir) in copies {
        if total <= max {
            break;
        }
        if keep.starts_with(&dir) {
            continue;
        }
        if std::fs::remove_dir_all(&dir).is_ok() {
            total -= len;
        }
    }
}

/// A path this Mac can read: `path` itself, or for a file on another Mac
/// (`rh:…`) a local copy, fetched the way the phone fetches it.
pub(crate) async fn local_file(
    app: &AppHandle,
    path: String,
    preview: bool,
) -> Result<String, String> {
    let Some((id, local)) = parse_ref(&path) else {
        return Ok(path);
    };
    let root = app.state::<AppState>().app_data_dir.join(FILES_DIR);
    let copy = copy_path(&root, id, local, preview);
    // A card and its viewer ask at the same time: the second waits for the
    // first's copy instead of pulling the file twice.
    static BUSY: std::sync::OnceLock<
        Mutex<HashMap<std::path::PathBuf, Arc<tokio::sync::Mutex<()>>>>,
    > = std::sync::OnceLock::new();
    let busy = BUSY.get_or_init(Default::default);
    let gate = busy
        .lock()
        .unwrap()
        .entry(copy.clone())
        .or_default()
        .clone();
    let result = {
        let _held = gate.lock().await;
        if is_fresh(&copy, local) {
            Ok(())
        } else {
            match fetch_copy(app, id, local, preview, &root, &copy).await {
                // An older copy beats nothing while the other Mac is away.
                Err(_) if copy.is_file() => Ok(()),
                r => r,
            }
        }
    };
    {
        // Two holders left: the map and us.
        let mut busy = busy.lock().unwrap();
        if Arc::strong_count(&gate) <= 2 {
            busy.remove(&copy);
        }
    }
    result.map(|_| copy.to_string_lossy().into_owned())
}

async fn fetch_copy(
    app: &AppHandle,
    id: &str,
    local: &str,
    preview: bool,
    root: &std::path::Path,
    copy: &std::path::Path,
) -> Result<(), String> {
    let reply = remote_hosts_rpc(
        app.clone(),
        id.to_string(),
        "artifacts.read".into(),
        Some(json!({ "path": local, "preview": preview })),
    )
    .await?;
    let data = reply["data"]
        .as_str()
        .ok_or("The other Mac sent no file.")?
        .to_string();
    let (root, copy) = (root.to_path_buf(), copy.to_path_buf());
    host::async_runtime::spawn_blocking(move || {
        let bytes = B64.decode(data).map_err(|e| e.to_string())?;
        let dir = copy.parent().ok_or("bad path")?;
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        // Never leave half a file under the final name.
        let part = root.join(format!("{}.part", uuid::Uuid::new_v4()));
        std::fs::write(&part, bytes)
            .and_then(|_| std::fs::rename(&part, &copy))
            .map_err(|e| {
                let _ = std::fs::remove_file(&part);
                e.to_string()
            })?;
        prune_copies(&root, &copy, FILES_MAX);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The local copy of a file on another Mac, for the `asset:` protocol.
/// `preview` asks for a small JPEG of an image; one the other Mac can't
/// shrink (an SVG) comes whole.
#[host::command]
pub async fn remote_hosts_file(
    app: AppHandle,
    path: String,
    preview: bool,
) -> Result<String, String> {
    if preview {
        if let Ok(copy) = local_file(&app, path.clone(), true).await {
            return Ok(copy);
        }
    }
    local_file(&app, path, false).await
}

fn stop(hosts: &RemoteHosts, id: &str) {
    if let Some(l) = hosts.live.lock().unwrap().remove(id) {
        l.task.abort();
    }
}

// ── Pairing offer ──────────────────────────────────────────────────────────

#[derive(Debug, Deserialize)]
struct Offer {
    sid: String,
    pk: String,
    relay: String,
    #[serde(default)]
    direct: Option<String>,
    #[serde(default)]
    lan: Vec<String>,
    ps: String,
    #[serde(default)]
    name: Option<String>,
}

fn parse_offer(link: &str) -> Result<Offer, String> {
    let bad = || {
        "That isn't a Cetus pairing link. Copy it from Settings → Remote on the other Mac."
            .to_string()
    };
    let link = link.trim();
    let encoded = link
        .split_once('#')
        .map(|(_, f)| f)
        .unwrap_or(link)
        .trim_start_matches("offer=");
    let bytes = B64URL
        .decode(encoded.trim_end_matches('='))
        .or_else(|_| B64.decode(encoded))
        .map_err(|_| bad())?;
    let offer: Offer = serde_json::from_slice(&bytes).map_err(|_| bad())?;
    if offer.sid.len() != 32 || offer.pk.is_empty() || offer.ps.is_empty() {
        return Err(bad());
    }
    Ok(offer)
}

// ── Connection ─────────────────────────────────────────────────────────────

enum Auth<'a> {
    Token(&'a str),
    Pair(&'a str),
}

fn hello_params(device_id: &str, server_id: &str, auth: Auth<'_>) -> Value {
    let mut p = json!({
        "deviceId": device_id,
        "deviceName": crate::remote_secure::mac_name(),
        "deviceKind": "mac",
        // Our own server id, so the other Mac can name us in the circle.
        "serverId": server_id,
    });
    match auth {
        Auth::Token(t) => p["token"] = json!(t),
        Auth::Pair(s) => p["pairingSecret"] = json!(s),
    }
    p
}

struct Conn {
    ws: Ws,
    t: snow::TransportState,
    via: Via,
    partial: Vec<u8>,
    next_id: u64,
}

impl Conn {
    async fn send(&mut self, value: &Value) -> Result<(), String> {
        let frames = encode_json(&mut self.t, value).map_err(|_| "encrypt failed".to_string())?;
        for f in frames {
            self.ws
                .send(Message::Binary(f))
                .await
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// Decrypts one frame; returns a JSON message once one is complete.
    fn open(&mut self, frame: &[u8]) -> Result<Option<Value>, String> {
        let mut buf = vec![0u8; frame.len()];
        let n = self
            .t
            .read_message(frame, &mut buf)
            .map_err(|_| "decrypt failed".to_string())?;
        if n == 0 {
            return Ok(None);
        }
        self.partial.extend_from_slice(&buf[1..n]);
        if self.partial.len() > MAX_MESSAGE {
            return Err("message too large".into());
        }
        if buf[0] & FLAG_LAST == 0 {
            return Ok(None);
        }
        let mut msg = std::mem::take(&mut self.partial);
        if buf[0] & FLAG_DEFLATE != 0 {
            msg = inflate(&msg).ok_or("inflate failed")?;
        }
        Ok(serde_json::from_slice(&msg).ok())
    }

    /// A request outside the session loop (hello). Pushes that arrive
    /// meanwhile are dropped; nothing is subscribed yet.
    async fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        self.next_id += 1;
        let id = self.next_id;
        self.send(&json!({"id": id, "method": method, "params": params}))
            .await?;
        let deadline = tokio::time::Instant::now() + CONNECT_TIMEOUT;
        loop {
            let msg = tokio::time::timeout_at(deadline, self.ws.next())
                .await
                .map_err(|_| "The other Mac didn't answer.".to_string())?;
            let bytes = match msg {
                Some(Ok(Message::Binary(b))) => b,
                Some(Ok(Message::Close(f))) => return Err(close_reason(f)),
                Some(Ok(_)) => continue,
                Some(Err(e)) => return Err(e.to_string()),
                None => return Err("connection closed".into()),
            };
            if let Some(v) = self.open(&bytes)? {
                if v["id"].as_u64() == Some(id) {
                    if let Some(e) = v.get("error").filter(|e| !e.is_null()) {
                        return Err(e
                            .as_str()
                            .map(str::to_string)
                            .unwrap_or_else(|| e.to_string()));
                    }
                    return Ok(v["result"].clone());
                }
            }
        }
    }

    async fn close(mut self) {
        let _ = self.ws.close(None).await;
    }
}

fn close_reason(f: Option<tokio_tungstenite::tungstenite::protocol::CloseFrame<'_>>) -> String {
    match f.map(|f| u16::from(f.code)) {
        Some(4404) => "The other Mac is offline or Remote is turned off there.".into(),
        Some(code) => format!("closed ({code})"),
        None => "closed".into(),
    }
}

/// Opens a socket and runs the Noise NK handshake against the pinned key.
async fn dial(url: String, pk: Vec<u8>, via: Via) -> Result<Conn, String> {
    let (mut ws, _) = tokio_tungstenite::connect_async(url.as_str())
        .await
        .map_err(|e| e.to_string())?;
    let mut hs = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
        .remote_public_key(&pk)
        .and_then(|b| b.prologue(PROLOGUE))
        .and_then(|b| b.build_initiator())
        .map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; NOISE_MAX];
    let n = hs.write_message(&[], &mut buf).map_err(|e| e.to_string())?;
    ws.send(Message::Binary(buf[..n].to_vec()))
        .await
        .map_err(|e| e.to_string())?;
    loop {
        match ws.next().await {
            Some(Ok(Message::Binary(b))) => {
                hs.read_message(&b, &mut buf)
                    .map_err(|_| HANDSHAKE_REFUSED.to_string())?;
                break;
            }
            // The host hangs up on a handshake it can't decrypt — a key that
            // changed since pairing. 4404 (Mac offline) keeps its own text.
            Some(Ok(Message::Close(f)))
                if f.as_ref().is_some_and(|f| u16::from(f.code) == 4404) =>
            {
                return Err(close_reason(f))
            }
            Some(Ok(Message::Close(_))) | Some(Err(_)) | None => {
                return Err(HANDSHAKE_REFUSED.into())
            }
            Some(Ok(_)) => continue,
        }
    }
    let t = hs.into_transport_mode().map_err(|e| e.to_string())?;
    Ok(Conn {
        ws,
        t,
        via,
        partial: Vec::new(),
        next_id: 0,
    })
}

#[derive(Clone, Copy, PartialEq)]
enum Candidates {
    All,
    DirectOnly,
}

/// Races every path to the host; direct ones first, the relay after a short
/// head start. Returns the first completed handshake.
async fn connect_any(rec: &HostRecord, which: Candidates) -> Result<(Conn, Via), String> {
    let pk = B64
        .decode(&rec.pk)
        .map_err(|_| "bad host key".to_string())?;
    let mut attempts: Vec<BoxFuture<'static, Result<Conn, String>>> = Vec::new();
    for url in &rec.lan {
        let (url, pk) = (url.clone(), pk.clone());
        attempts.push(
            async move {
                tokio::time::timeout(LAN_TIMEOUT, dial(url, pk, Via::Lan))
                    .await
                    .map_err(|_| "timeout".to_string())?
            }
            .boxed(),
        );
    }
    if let Some(url) = rec.direct.clone() {
        let pk = pk.clone();
        attempts.push(
            async move {
                tokio::time::timeout(CONNECT_TIMEOUT, dial(url, pk, Via::Tailscale))
                    .await
                    .map_err(|_| "timeout".to_string())?
            }
            .boxed(),
        );
    }
    if which == Candidates::All {
        let url = format!(
            "{}/v1/client?sid={}",
            rec.relay.trim_end_matches('/'),
            rec.id
        );
        let pk = pk.clone();
        let head_start = !attempts.is_empty();
        attempts.push(
            async move {
                if head_start {
                    tokio::time::sleep(DIRECT_HEAD_START).await;
                }
                tokio::time::timeout(CONNECT_TIMEOUT, dial(url, pk, Via::Relay))
                    .await
                    .map_err(|_| "timeout".to_string())?
            }
            .boxed(),
        );
    }
    if attempts.is_empty() {
        return Err("no direct path".into());
    }
    // First success wins; if all fail, prefer the relay's error (the most
    // telling one: "Mac offline", key mismatch…).
    let mut last_err = String::from("unreachable");
    let mut pending = attempts;
    while !pending.is_empty() {
        let (res, _, rest) = futures_util::future::select_all(pending).await;
        pending = rest;
        match res {
            Ok(conn) => {
                let via = conn.via;
                return Ok((conn, via));
            }
            Err(e) => last_err = e,
        }
    }
    Err(last_err)
}

/// Connect + `hello` with our device token.
async fn connect_authed(
    app: &AppHandle,
    rec: &HostRecord,
    which: Candidates,
) -> Result<(Conn, Value), String> {
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    let (mut conn, _) = connect_any(rec, which).await?;
    let reply = conn
        .call(
            "hello",
            hello_params(
                &hosts.device_id,
                &own_server_id(app),
                Auth::Token(&rec.token),
            ),
        )
        .await?;
    Ok((conn, reply))
}

// ── Per-host session manager ───────────────────────────────────────────────

async fn run_host(app: AppHandle, id: String, mut rx: mpsc::Receiver<Request>, kick: Arc<Notify>) {
    let hosts = app.state::<Arc<RemoteHosts>>().inner().clone();
    let mut backoff = Duration::from_secs(1);
    let mut ready: Option<(Conn, Value)> = None;
    loop {
        let Some(rec) = hosts.record(&id) else { return };
        let attempt = match ready.take() {
            Some(c) => Ok(c),
            None => {
                set_status(&app, &id, |s| {
                    s.state = "connecting";
                });
                connect_authed(&app, &rec, Candidates::All).await
            }
        };
        match attempt {
            Ok((conn, hello)) => {
                backoff = Duration::from_secs(1);
                let state = app.state::<AppState>();
                hosts.update(&state.store, &id, |h| {
                    h.last_seen_at = chrono::Utc::now().timestamp_millis();
                    if let Some(name) = hello["macName"].as_str().filter(|s| !s.is_empty()) {
                        h.name = name.to_string();
                    }
                    if let Some(lan) = hello["lan"].as_array() {
                        h.lan = lan
                            .iter()
                            .filter_map(|v| v.as_str().map(str::to_string))
                            .collect();
                    }
                });
                let via = conn.via;
                set_status(&app, &id, |s| {
                    s.state = "online";
                    s.via = Some(via);
                    s.error = None;
                });
                // Whatever we missed while away: refetch.
                emit_event(&app, &id, json!({"type": "resync"}));
                // Trade forgotten / re-paired members with it.
                crate::remote_mesh::sync_with(&app, &id);
                let end = session(&app, &id, conn, &mut rx).await;
                match end {
                    SessionEnd::Upgrade(next) => {
                        ready = Some(*next);
                        continue;
                    }
                    SessionEnd::Closed(reason) => {
                        tracing::info!("remote host {id}: session ended: {reason}");
                        set_status(&app, &id, |s| {
                            s.state = "offline";
                            s.via = None;
                            s.error = Some(reason);
                            s.latency_ms = None;
                        });
                        // A dropped session usually comes right back (sleep,
                        // network switch): retry at once, once.
                        backoff = Duration::from_millis(300);
                    }
                }
            }
            Err(e) => {
                let unpaired = e.contains("unpaired");
                set_status(&app, &id, |s| {
                    s.state = if unpaired { "unpaired" } else { "offline" };
                    s.via = None;
                    s.error = Some(if unpaired {
                        "This Mac was removed on the other side. Pair it again.".into()
                    } else {
                        e.clone()
                    });
                    s.latency_ms = None;
                });
                if unpaired {
                    // Only a manual retry (or re-pair) helps.
                    backoff = Duration::from_secs(3600);
                }
            }
        }
        // Wait out the backoff; requests meanwhile fail fast, a kick retries.
        let wake = tokio::time::sleep(backoff);
        tokio::pin!(wake);
        loop {
            tokio::select! {
                _ = &mut wake => break,
                _ = kick.notified() => { backoff = Duration::from_secs(1); break; }
                req = rx.recv() => match req {
                    Some(r) => { let _ = r.reply.send(Err("offline".into())); }
                    None => return,
                },
            }
        }
        backoff = (backoff * 2).clamp(Duration::from_secs(1), MAX_BACKOFF);
    }
}

enum SessionEnd {
    Closed(String),
    /// A faster path answered; carry on over it.
    Upgrade(Box<(Conn, Value)>),
}

async fn session(
    app: &AppHandle,
    id: &str,
    conn: Conn,
    rx: &mut mpsc::Receiver<Request>,
) -> SessionEnd {
    let Conn {
        ws,
        mut t,
        via,
        mut partial,
        mut next_id,
    } = conn;
    let (mut sink, mut stream) = ws.split();
    let mut pending: HashMap<u64, oneshot::Sender<Result<Value, String>>> = HashMap::new();
    let mut ping = tokio::time::interval(PING_EVERY);
    ping.tick().await;
    let mut last_rx = Instant::now();
    let mut ping_sent: Option<Instant> = None;
    let mut upgrade_timer = tokio::time::interval(UPGRADE_EVERY);
    upgrade_timer.tick().await;
    let mut probe: Option<oneshot::Receiver<Result<(Conn, Value), String>>> = None;
    let mut upgraded: Option<(Conn, Value)> = None;
    let fail_all = |pending: &mut HashMap<u64, oneshot::Sender<Result<Value, String>>>| {
        for (_, tx) in pending.drain() {
            let _ = tx.send(Err("The connection dropped. Try again.".into()));
        }
    };

    let reason = loop {
        // Switch paths only between requests, so nothing in flight is lost.
        if upgraded.is_some() && pending.is_empty() {
            let _ = sink.close().await;
            return SessionEnd::Upgrade(Box::new(upgraded.take().unwrap()));
        }
        tokio::select! {
            msg = stream.next() => {
                let bytes = match msg {
                    Some(Ok(Message::Binary(b))) => b,
                    Some(Ok(Message::Pong(_))) => {
                        last_rx = Instant::now();
                        if let Some(at) = ping_sent.take() {
                            let ms = at.elapsed().as_millis() as u64;
                            set_status(app, id, |s| s.latency_ms = Some(ms));
                        }
                        continue;
                    }
                    Some(Ok(Message::Close(f))) => break close_reason(f),
                    Some(Ok(_)) => { last_rx = Instant::now(); continue; }
                    Some(Err(e)) => break e.to_string(),
                    None => break "connection closed".into(),
                };
                last_rx = Instant::now();
                let mut buf = vec![0u8; bytes.len()];
                let Ok(n) = t.read_message(&bytes, &mut buf) else { break "decrypt failed".into() };
                if n == 0 { continue; }
                partial.extend_from_slice(&buf[1..n]);
                if partial.len() > MAX_MESSAGE { break "message too large".into(); }
                if buf[0] & FLAG_LAST == 0 { continue; }
                let mut msg = std::mem::take(&mut partial);
                if buf[0] & FLAG_DEFLATE != 0 {
                    let Some(plain) = inflate(&msg) else { break "inflate failed".into() };
                    msg = plain;
                }
                let Ok(v) = serde_json::from_slice::<Value>(&msg) else { continue };
                if let Some(event) = v.get("event") {
                    emit_event(app, id, event.clone());
                } else if let Some(rid) = v.get("id").and_then(Value::as_u64) {
                    if let Some(tx) = pending.remove(&rid) {
                        let res = match v.get("error").filter(|e| !e.is_null()) {
                            Some(e) => Err(e.as_str().map(str::to_string).unwrap_or_else(|| e.to_string())),
                            None => Ok(v.get("result").cloned().unwrap_or(Value::Null)),
                        };
                        let _ = tx.send(res);
                    }
                }
            }
            req = rx.recv() => {
                let Some(req) = req else { break "stopped".into() };
                next_id += 1;
                let rid = next_id;
                let frames = match encode_json(&mut t, &json!({"id": rid, "method": req.method, "params": req.params})) {
                    Ok(f) => f,
                    Err(_) => { let _ = req.reply.send(Err("encrypt failed".into())); continue; }
                };
                pending.insert(rid, req.reply);
                let mut failed = None;
                for f in frames {
                    if let Err(e) = sink.send(Message::Binary(f)).await { failed = Some(e.to_string()); break; }
                }
                if let Some(e) = failed { break e; }
            }
            _ = ping.tick() => {
                if last_rx.elapsed() > DEAD_AFTER { break "no response".into(); }
                if ping_sent.is_none() { ping_sent = Some(Instant::now()); }
                if let Err(e) = sink.send(Message::Ping(Vec::new())).await { break e.to_string(); }
            }
            _ = upgrade_timer.tick(), if via == Via::Relay && probe.is_none() && upgraded.is_none() => {
                if let Some(rec) = app.state::<Arc<RemoteHosts>>().record(id) {
                    if !rec.lan.is_empty() || rec.direct.is_some() {
                        let (tx, rx2) = oneshot::channel();
                        let app2 = app.clone();
                        host::async_runtime::spawn(async move {
                            let _ = tx.send(connect_authed(&app2, &rec, Candidates::DirectOnly).await);
                        });
                        probe = Some(rx2);
                    }
                }
            }
            res = async { probe.as_mut().unwrap().await }, if probe.is_some() => {
                probe = None;
                if let Ok(Ok(next)) = res {
                    tracing::info!("remote host {id}: moving to a direct path ({:?})", next.0.via);
                    upgraded = Some(next);
                }
            }
        }
    };
    fail_all(&mut pending);
    SessionEnd::Closed(reason)
}

fn emit_event(app: &AppHandle, host_id: &str, event: Value) {
    let _ = app.emit(
        "remote-host-event",
        json!({ "hostId": host_id, "event": event }),
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_redial_reads_as_offline() {
        let status = |error: Option<&str>| {
            let mut h = HostInfo {
                id: "a".into(),
                name: "Air".into(),
                status: "connecting".into(),
                via: None,
                error: error.map(str::to_string),
                paired_at: 0,
                last_seen_at: 0,
                latency_ms: None,
            };
            settle(&mut h);
            h.status
        };
        assert_eq!(status(None), "connecting");
        assert_eq!(status(Some("no answer")), "offline");
    }

    #[test]
    fn parses_pairing_link() {
        let offer = json!({
            "v": 1, "sid": "0123456789abcdef0123456789abcdef", "pk": "a2V5",
            "relay": "wss://relay.cetus.run", "ps": "secret", "name": "Studio",
            "lan": ["ws://studio.local:17383/v1/direct"],
        });
        let link = format!("cetus://pair#{}", B64URL.encode(offer.to_string()));
        let o = parse_offer(&link).unwrap();
        assert_eq!(o.sid, "0123456789abcdef0123456789abcdef");
        assert_eq!(o.lan.len(), 1);
        assert_eq!(o.name.as_deref(), Some("Studio"));
        assert!(parse_offer("https://example.com").is_err());
    }

    /// A minimal stand-in for another Mac's `/v1/direct`: Noise NK responder
    /// that answers `hello` with a big (chunked + deflated) reply.
    async fn fake_host(kp: snow::Keypair) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut ws = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let mut hs = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
                .local_private_key(&kp.private)
                .unwrap()
                .prologue(PROLOGUE)
                .unwrap()
                .build_responder()
                .unwrap();
            let mut buf = vec![0u8; NOISE_MAX];
            let Some(Ok(Message::Binary(m1))) = ws.next().await else {
                panic!()
            };
            if hs.read_message(&m1, &mut buf).is_err() {
                // Like the real host: hang up on a bad handshake.
                let _ = ws.close(None).await;
                return;
            }
            let n = hs.write_message(&[], &mut buf).unwrap();
            ws.send(Message::Binary(buf[..n].to_vec())).await.unwrap();
            let mut t = hs.into_transport_mode().unwrap();
            let Some(Ok(Message::Binary(f))) = ws.next().await else {
                panic!()
            };
            let mut plain = vec![0u8; f.len()];
            let n = t.read_message(&f, &mut plain).unwrap();
            let req: Value = serde_json::from_slice(&plain[1..n]).unwrap();
            assert_eq!(req["method"], "hello");
            assert_eq!(req["params"]["token"], "tok");
            let reply = json!({"id": req["id"], "result": {
                "macName": "Studio", "pad": "z".repeat(300_000),
            }});
            for frame in encode_json(&mut t, &reply).unwrap() {
                ws.send(Message::Binary(frame)).await.unwrap();
            }
            // Keep the socket open until the client is done.
            let _ = ws.next().await;
        });
        format!("ws://{addr}/v1/direct")
    }

    #[tokio::test]
    async fn lan_path_wins_and_hello_round_trips() {
        let kp = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .generate_keypair()
            .unwrap();
        let pk = B64.encode(&kp.public);
        let url = fake_host(kp).await;
        let rec = HostRecord {
            id: "0123456789abcdef0123456789abcdef".into(),
            name: "Mac".into(),
            pk,
            // Unreachable relay: the LAN path must win on its own.
            relay: "ws://127.0.0.1:9".into(),
            direct: None,
            lan: vec!["ws://127.0.0.1:1/v1/direct".into(), url],
            token: "tok".into(),
            paired_at: 0,
            last_seen_at: 0,
        };
        let (mut conn, via) = connect_any(&rec, Candidates::All).await.unwrap();
        assert_eq!(via, Via::Lan);
        let reply = conn
            .call("hello", hello_params("dev", "sid", Auth::Token("tok")))
            .await
            .unwrap();
        assert_eq!(reply["macName"], "Studio");
        assert_eq!(reply["pad"].as_str().unwrap().len(), 300_000);
        conn.close().await;
    }

    #[test]
    fn remote_file_refs_and_copies() {
        let id = "0123456789abcdef0123456789abcdef";
        let r = format!("rh:{id}:/Users/x/a:b.png");
        assert_eq!(parse_ref(&r), Some((id, "/Users/x/a:b.png")));
        assert_eq!(parse_ref("/Users/x/a.png"), None);
        assert_eq!(parse_ref("rh:short:/a"), None);
        let root = std::path::Path::new("/cache");
        let full = copy_path(root, id, "/Users/x/a.png", false);
        assert_eq!(full.file_name().unwrap(), "a.png");
        assert_ne!(
            full.parent(),
            copy_path(root, id, "/Users/y/a.png", false).parent()
        );
        assert_ne!(
            full.parent(),
            copy_path(root, id, "/Users/x/a.png", true).parent()
        );
        // A hostile path stays inside the cache.
        assert_eq!(
            copy_path(root, id, "/x/../..", false).file_name().unwrap(),
            "file"
        );
    }

    #[test]
    fn old_copies_are_dropped_first() {
        let root = std::env::temp_dir().join(format!("cetus-rf-{}", uuid::Uuid::new_v4()));
        let mk = |dir: &str| {
            let d = root.join(dir);
            std::fs::create_dir_all(&d).unwrap();
            std::fs::write(d.join("f"), [0u8; 10]).unwrap();
            std::thread::sleep(Duration::from_millis(20));
            d.join("f")
        };
        let (old, mid, new) = (mk("a"), mk("b"), mk("c"));
        prune_copies(&root, &new, 20);
        assert!(!old.exists() && mid.exists() && new.exists());
        prune_copies(&root, &mid, 5);
        assert!(mid.exists() && !new.exists());
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[tokio::test]
    async fn wrong_key_is_rejected() {
        let kp = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .generate_keypair()
            .unwrap();
        let other = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .generate_keypair()
            .unwrap();
        let url = fake_host(kp).await;
        let err = dial(url, other.public, Via::Lan).await.err().unwrap();
        assert_eq!(err, HANDSHAKE_REFUSED);
    }
}
