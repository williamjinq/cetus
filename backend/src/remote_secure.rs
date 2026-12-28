//! End-to-end encrypted channel between this Mac and the Cetus iOS app.
//!
//! Transport-agnostic: the same [`Session`] runs behind the Cloudflare relay
//! (`relay.cetus.run`, see /relay) and behind the direct WebSocket on the
//! local remote server (`/v1/direct`, reachable over Tailscale). Neither the
//! relay nor anything on the path sees plaintext.
//!
//! ## Protocol (v1)
//! - Pairing QR: `cetus://pair#<base64url(JSON offer)>`, offer =
//!   `{v:1, sid, pk, relay, direct?, ps, name}` — `pk` is this Mac's static
//!   X25519 key (base64), `ps` a one-time pairing secret.
//! - Handshake: `Noise_NK_25519_ChaChaPoly_SHA256`, prologue
//!   [`PROLOGUE`]. The phone (initiator) knows `pk` from the QR, so a relay
//!   or network attacker can't stand in for the Mac. Message 1 is the phone's
//!   first binary frame, message 2 our reply; both payloads are empty.
//! - After that every frame is one Noise transport message whose plaintext is
//!   `[flags:u8][chunk]`; bit 0 set = last chunk of a JSON message (Noise caps
//!   a message at 64 KiB, history replies are larger); bit 1 set (on every
//!   chunk) = the reassembled bytes are raw DEFLATE (RFC 1951). Home uplinks
//!   are often a few dozen KB/s, so anything over [`COMPRESS_OVER`] is
//!   compressed before encryption.
//! - JSON messages: requests `{id, method, params}`, replies `{id, result}` /
//!   `{id, error}`, pushes `{event}` (the desktop's `app-event` payloads).
//! - The first request must be `hello {deviceId, deviceName, token}` (a paired
//!   phone) or `hello {deviceId, deviceName, pairingSecret}` (pairing, answered
//!   with a fresh `deviceToken`). Nothing else is served before it.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use host::{AppHandle, Manager};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::sync::{broadcast, mpsc};

use crate::AppState;

pub const PROLOGUE: &[u8] = b"cetus-remote-v1";
pub(crate) const NOISE_PARAMS: &str = "Noise_NK_25519_ChaChaPoly_SHA256";
pub(crate) const NOISE_MAX: usize = 65_535;
/// Plaintext bytes per transport message: 64 KiB minus the 16-byte tag and
/// our 1-byte flags header.
const CHUNK: usize = NOISE_MAX - 16 - 1;
/// Reassembled JSON messages larger than this are dropped (abuse guard; the
/// phone sends prompts and the odd image, not bulk data). Has to hold the
/// largest file `artifacts.read` hands out: 24 MB, a third more as base64.
pub(crate) const MAX_MESSAGE: usize = 36 << 20;
const COMPRESS_OVER: usize = 1024;
pub(crate) const FLAG_LAST: u8 = 1;
pub(crate) const FLAG_DEFLATE: u8 = 2;
const PAIRING_TTL: Duration = Duration::from_secs(15 * 60);
pub const DEFAULT_RELAY: &str = "wss://relay.cetus.run";

const KEY_SETTING: &str = "remote.e2e.static_key";
const SID_SETTING: &str = "remote.e2e.server_id";
const RELAY_KEY_SETTING: &str = "remote.e2e.relay_key";
const DEVICES_SETTING: &str = "remote.e2e.devices";
const RELAY_URL_SETTING: &str = "remote.relay_url";

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;
const B64URL: base64::engine::GeneralPurpose = base64::engine::general_purpose::URL_SAFE_NO_PAD;

// ── Identity, devices, pairing ─────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    token_hash: String,
    pub paired_at: i64,
    pub last_seen_at: i64,
    /// Where to send this phone's notifications (see `remote_push.rs`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub push: Option<crate::remote_push::PushRegistration>,
    /// For another Mac's Cetus: its own server id, so the circle can name it
    /// (see `remote_mesh.rs`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server_id: Option<String>,
}

/// What Settings shows for a paired phone.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub paired_at: i64,
    pub last_seen_at: i64,
    pub online: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayStatus {
    pub url: String,
    pub connected: bool,
    pub error: Option<String>,
}

pub struct SecureState {
    static_private: Vec<u8>,
    static_public: Vec<u8>,
    pub server_id: String,
    relay_key: String,
    pairing: Mutex<(String, Instant)>,
    devices: Mutex<Vec<Device>>,
    /// Device ids with a live session (for Settings' "online" dot).
    online: Mutex<HashMap<String, usize>>,
    /// Device ids with a session whose app is on screen: those already see
    /// what a push would say, so they're skipped.
    foreground: Mutex<HashMap<String, usize>>,
    revoked: broadcast::Sender<String>,
    pub relay: Mutex<RelayStatus>,
}

fn random_hex(bytes: usize) -> String {
    let mut s = String::new();
    while s.len() < bytes * 2 {
        s.push_str(&uuid::Uuid::new_v4().simple().to_string());
    }
    s.truncate(bytes * 2);
    s
}

fn sha256_hex(s: &str) -> String {
    Sha256::digest(s.as_bytes())
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Constant-time-ish string compare for secrets.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

impl SecureState {
    pub fn load(store: &crate::store::Store) -> Self {
        let get = |k: &str| {
            store
                .get_setting(k)
                .ok()
                .flatten()
                .filter(|v| !v.is_empty())
        };
        let (static_private, static_public) = get(KEY_SETTING)
            .and_then(|v| B64.decode(v).ok())
            .filter(|k| k.len() == 32)
            .and_then(|private| public_key(&private).map(|public| (private, public)))
            .unwrap_or_else(|| {
                let kp = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
                    .generate_keypair()
                    .expect("generate Noise keypair");
                let _ = store.set_setting(KEY_SETTING, &B64.encode(&kp.private));
                (kp.private, kp.public)
            });
        let server_id = get(SID_SETTING)
            .filter(|v| v.len() == 32)
            .unwrap_or_else(|| {
                let v = random_hex(16);
                let _ = store.set_setting(SID_SETTING, &v);
                v
            });
        let relay_key = get(RELAY_KEY_SETTING)
            .filter(|v| v.len() >= 32)
            .unwrap_or_else(|| {
                let v = random_hex(32);
                let _ = store.set_setting(RELAY_KEY_SETTING, &v);
                v
            });
        let devices: Vec<Device> = get(DEVICES_SETTING)
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or_default();
        Self {
            static_private,
            static_public,
            server_id,
            relay_key,
            pairing: Mutex::new((random_hex(16), Instant::now())),
            devices: Mutex::new(devices),
            online: Mutex::new(HashMap::new()),
            foreground: Mutex::new(HashMap::new()),
            revoked: broadcast::channel(16).0,
            relay: Mutex::new(RelayStatus::default()),
        }
    }

    /// The secret that proves to the relay we own this room.
    pub(crate) fn relay_key(&self) -> &str {
        &self.relay_key
    }

    pub fn public_key_b64(&self) -> String {
        B64.encode(&self.static_public)
    }

    /// Current one-time pairing secret, rotated when it has aged out.
    pub fn pairing_secret(&self) -> String {
        let mut p = self.pairing.lock().unwrap();
        if p.1.elapsed() > PAIRING_TTL {
            *p = (random_hex(16), Instant::now());
        }
        p.0.clone()
    }

    fn rotate_pairing(&self) {
        *self.pairing.lock().unwrap() = (random_hex(16), Instant::now());
    }

    pub fn devices(&self) -> Vec<DeviceInfo> {
        let online = self.online.lock().unwrap();
        self.devices
            .lock()
            .unwrap()
            .iter()
            .map(|d| DeviceInfo {
                id: d.id.clone(),
                name: d.name.clone(),
                paired_at: d.paired_at,
                last_seen_at: d.last_seen_at,
                online: online.get(&d.id).is_some_and(|n| *n > 0),
            })
            .collect()
    }

    fn save_devices(&self, store: &crate::store::Store) {
        let json = serde_json::to_string(&*self.devices.lock().unwrap()).unwrap_or_default();
        let _ = store.set_setting(DEVICES_SETTING, &json);
    }

    pub fn revoke(&self, store: &crate::store::Store, id: &str) {
        self.devices.lock().unwrap().retain(|d| d.id != id);
        self.save_devices(store);
        let _ = self.revoked.send(id.to_string());
    }

    /// The server id a paired Mac reported for itself, if this device is one.
    pub(crate) fn device_server_id(&self, id: &str) -> Option<String> {
        self.devices
            .lock()
            .unwrap()
            .iter()
            .find(|d| d.id == id)
            .and_then(|d| d.server_id.clone())
    }

    /// The device id a paired Mac uses here, found by its server id.
    pub(crate) fn device_for_server(&self, server_id: &str) -> Option<String> {
        self.devices
            .lock()
            .unwrap()
            .iter()
            .find(|d| d.server_id.as_deref() == Some(server_id))
            .map(|d| d.id.clone())
    }

    /// Revokes every device matching a circle member: by device id, or by
    /// the server id a Mac reported. Returns whether anything was removed.
    pub(crate) fn revoke_member(
        &self,
        store: &crate::store::Store,
        member: &str,
        device: Option<&str>,
    ) -> bool {
        let gone: Vec<String> = self
            .devices
            .lock()
            .unwrap()
            .iter()
            .filter(|d| {
                d.id == member
                    || Some(d.id.as_str()) == device
                    || d.server_id.as_deref() == Some(member)
            })
            .map(|d| d.id.clone())
            .collect();
        for id in &gone {
            self.revoke(store, id);
        }
        !gone.is_empty()
    }

    /// Store (or, with `None`, drop) a device's push registration.
    pub(crate) fn set_push(
        &self,
        store: &crate::store::Store,
        id: &str,
        push: Option<crate::remote_push::PushRegistration>,
    ) {
        let mut changed = false;
        if let Some(d) = self.devices.lock().unwrap().iter_mut().find(|d| d.id == id) {
            changed = d.push != push;
            d.push = push;
        }
        if changed {
            self.save_devices(store);
        }
    }

    /// Phones to notify: registered and not looking at the app right now.
    pub(crate) fn push_targets(&self) -> Vec<(String, crate::remote_push::PushRegistration)> {
        let foreground = self.foreground.lock().unwrap();
        self.devices
            .lock()
            .unwrap()
            .iter()
            .filter(|d| !foreground.get(&d.id).is_some_and(|n| *n > 0))
            .filter_map(|d| d.push.clone().map(|p| (d.id.clone(), p)))
            .collect()
    }

    fn set_foreground(&self, id: &str, on: bool) {
        let mut fg = self.foreground.lock().unwrap();
        let n = fg.entry(id.to_string()).or_default();
        *n = if on { *n + 1 } else { n.saturating_sub(1) };
    }

    pub fn relay_url(&self, store: &crate::store::Store) -> String {
        std::env::var("CETUS_RELAY_URL")
            .ok()
            .or_else(|| store.get_setting(RELAY_URL_SETTING).ok().flatten())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| DEFAULT_RELAY.to_string())
            .trim_end_matches('/')
            .to_string()
    }

    /// The `cetus://pair#…` link the QR encodes.
    pub fn pairing_link(
        &self,
        relay: &str,
        direct: Option<&str>,
        lan: &[String],
        name: &str,
    ) -> String {
        let mut offer = json!({
            "v": 1,
            "sid": self.server_id,
            "pk": self.public_key_b64(),
            "relay": relay,
            "ps": self.pairing_secret(),
            "name": name,
        });
        if let Some(d) = direct {
            offer["direct"] = json!(d);
        }
        if !lan.is_empty() {
            offer["lan"] = json!(lan);
        }
        format!("cetus://pair#{}", B64URL.encode(offer.to_string()))
    }

    /// Checks a `hello`; returns the device id and, when pairing, its new token.
    fn authenticate(
        &self,
        store: &crate::store::Store,
        params: &Value,
    ) -> Result<(String, Option<String>), String> {
        let device_id = params["deviceId"].as_str().unwrap_or("").trim().to_string();
        if device_id.is_empty() || device_id.len() > 128 {
            return Err("missing deviceId".into());
        }
        let name = params["deviceName"]
            .as_str()
            .unwrap_or("Device")
            .chars()
            .take(80)
            .collect::<String>();
        let now = chrono::Utc::now().timestamp_millis();
        let server_id = params["serverId"]
            .as_str()
            .filter(|s| s.len() == 32)
            .map(str::to_string);
        if let Some(token) = params["token"].as_str() {
            let hash = sha256_hex(token);
            let mut devices = self.devices.lock().unwrap();
            let Some(d) = devices
                .iter_mut()
                .find(|d| d.id == device_id && same(&d.token_hash, &hash))
            else {
                return Err("unpaired".into());
            };
            d.last_seen_at = now;
            if !name.is_empty() {
                d.name = name;
            }
            if server_id.is_some() {
                d.server_id = server_id;
            }
            drop(devices);
            self.save_devices(store);
            return Ok((device_id, None));
        }
        let secret = params["pairingSecret"].as_str().unwrap_or("");
        let current = self.pairing_secret();
        if secret.is_empty() || !same(secret, &current) {
            return Err(
                "This pairing code has expired. Scan the QR code in Cetus Settings again.".into(),
            );
        }
        // One-time: the next phone needs a freshly shown QR.
        self.rotate_pairing();
        let token = random_hex(32);
        {
            let mut devices = self.devices.lock().unwrap();
            devices.retain(|d| d.id != device_id);
            devices.push(Device {
                id: device_id.clone(),
                name,
                token_hash: sha256_hex(&token),
                paired_at: now,
                last_seen_at: now,
                push: None,
                server_id,
            });
        }
        self.save_devices(store);
        Ok((device_id, Some(token)))
    }
}

fn public_key(private: &[u8]) -> Option<Vec<u8>> {
    use snow::params::DHChoice;
    use snow::resolvers::{CryptoResolver, DefaultResolver};
    let mut dh = DefaultResolver.resolve_dh(&DHChoice::Curve25519)?;
    dh.set(private);
    Some(dh.pubkey().to_vec())
}

// ── Session ────────────────────────────────────────────────────────────────

/// One phone connection. Feed it inbound frames; it writes outbound frames to
/// `out`. Dropping the inbound sender ends it.
pub fn spawn_session(
    app: AppHandle,
    web: crate::remote::WebState,
    mut inbound: mpsc::Receiver<Vec<u8>>,
    out: mpsc::Sender<Vec<u8>>,
) {
    host::async_runtime::spawn(async move {
        let secure = app.state::<Arc<SecureState>>().inner().clone();
        let hs = match snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .local_private_key(&secure.static_private)
            .and_then(|b| b.prologue(PROLOGUE))
            .and_then(|b| b.build_responder())
        {
            Ok(hs) => hs,
            Err(e) => {
                tracing::error!("remote: noise init failed: {e}");
                return;
            }
        };
        // Handshake until the first exchange completes, transport after.
        let mut handshake = Some(hs);
        let mut transport: Option<snow::TransportState> = None;
        let mut partial: Vec<u8> = Vec::new();
        let mut device: Option<String> = None;
        let mut foreground = false;
        let mut events = web.events.subscribe();
        let mut revoked = secure.revoked.subscribe();
        // Replies are produced off the read loop so a slow command (send_prompt
        // can take a moment) never stalls event delivery or other requests.
        let (reply_tx, mut reply_rx) = mpsc::channel::<Value>(64);

        loop {
            tokio::select! {
                frame = inbound.recv() => {
                    let Some(frame) = frame else { break };
                    if let Some(mut hs) = handshake.take() {
                        let mut buf = vec![0u8; NOISE_MAX];
                        if hs.read_message(&frame, &mut buf).is_err() {
                            break;
                        }
                        let Ok(n) = hs.write_message(&[], &mut buf) else { break };
                        if out.send(buf[..n].to_vec()).await.is_err() {
                            break;
                        }
                        match hs.into_transport_mode() {
                            Ok(t) => transport = Some(t),
                            Err(_) => break,
                        }
                        continue;
                    }
                    let Some(t) = transport.as_mut() else { break };
                    {
                        {
                            let mut buf = vec![0u8; frame.len()];
                            let Ok(n) = t.read_message(&frame, &mut buf) else { break };
                            if n == 0 { continue; }
                            partial.extend_from_slice(&buf[1..n]);
                            if partial.len() > MAX_MESSAGE { break; }
                            if buf[0] & FLAG_LAST == 0 { continue; }
                            let mut msg = std::mem::take(&mut partial);
                            if buf[0] & FLAG_DEFLATE != 0 {
                                let Some(plain) = inflate(&msg) else { break };
                                msg = plain;
                            }
                            let Ok(req) = serde_json::from_slice::<Value>(&msg) else { continue };
                            let id = req["id"].clone();
                            let method = req["method"].as_str().unwrap_or("").to_string();
                            let params = req["params"].clone();
                            if method == "hello" {
                                let state = app.state::<AppState>();
                                let reply = match secure.authenticate(&state.store, &params) {
                                    Ok((dev, token)) => {
                                        if token.is_some() {
                                            // Paired by hand (QR or link):
                                            // welcome it back into the circle
                                            // if it had been forgotten.
                                            crate::remote_mesh::revive_device(&app, &dev);
                                        }
                                        if device.is_none() {
                                            *secure.online.lock().unwrap().entry(dev.clone()).or_default() += 1;
                                        }
                                        device = Some(dev);
                                        json!({"id": id, "result": {
                                            "deviceToken": token,
                                            "macName": mac_name(),
                                            "serverId": secure.server_id,
                                            // Current LAN addresses, so a
                                            // paired Mac follows DHCP changes.
                                            "lan": crate::remote::lan_urls(&state.store),
                                            "protocol": 1,
                                            // Understands push.register.
                                            "push": true,
                                            // Repeats of a send with the same
                                            // `clientId` run once.
                                            "sendOnce": true,
                                        }})
                                    }
                                    Err(e) => json!({"id": id, "error": e}),
                                };
                                if send_json(t, &out, &reply).await.is_err() { break; }
                                continue;
                            }
                            if method == "devices.forgetSelf" {
                                // A paired Mac removed us: drop its device so
                                // it stops showing in Settings.
                                if let Some(dev) = device.clone() {
                                    let state = app.state::<AppState>();
                                    let reply = json!({"id": id, "result": null});
                                    if send_json(t, &out, &reply).await.is_err() { break; }
                                    secure.revoke(&state.store, &dev);
                                }
                                continue;
                            }
                            if let (Some(dev), true) = (device.clone(), method.starts_with("push.")) {
                                let state = app.state::<AppState>();
                                let reply = match method.as_str() {
                                    "push.register" => match crate::remote_push::PushRegistration::from_params(&params) {
                                        Ok(reg) => {
                                            secure.set_push(&state.store, &dev, Some(reg));
                                            json!({"id": id, "result": null})
                                        }
                                        Err(e) => json!({"id": id, "error": e}),
                                    },
                                    "push.unregister" => {
                                        secure.set_push(&state.store, &dev, None);
                                        json!({"id": id, "result": null})
                                    }
                                    // The app came on screen / went away.
                                    "push.presence" => {
                                        let on = params["foreground"].as_bool().unwrap_or(false);
                                        if on != foreground {
                                            foreground = on;
                                            secure.set_foreground(&dev, on);
                                        }
                                        json!({"id": id, "result": null})
                                    }
                                    _ => json!({"id": id, "error": format!("unknown method {method}")}),
                                };
                                if send_json(t, &out, &reply).await.is_err() { break; }
                                continue;
                            }
                            if device.is_none() {
                                let reply = json!({"id": id, "error": "unauthenticated"});
                                if send_json(t, &out, &reply).await.is_err() { break; }
                                continue;
                            }
                            let web = web.clone();
                            let tx = reply_tx.clone();
                            host::async_runtime::spawn(async move {
                                let result = if method.starts_with("mesh.") {
                                    crate::remote_mesh::rpc(&web.app, &method, params).await
                                } else {
                                    crate::remote::rpc(&web, &method, params).await
                                };
                                let reply = match result {
                                    Ok(result) => json!({"id": id, "result": result}),
                                    Err(error) => json!({"id": id, "error": error}),
                                };
                                let _ = tx.send(reply).await;
                            });
                        }
                    }
                }
                Some(reply) = reply_rx.recv() => {
                    if let Some(t) = transport.as_mut() {
                        if send_json(t, &out, &reply).await.is_err() { break; }
                    }
                }
                ev = events.recv(), if device.is_some() => {
                    let payload = match ev {
                        Ok(p) => p,
                        Err(broadcast::error::RecvError::Lagged(_)) => {
                            // Missed deltas: tell the phone to refetch.
                            json!({"type": "resync"}).to_string()
                        }
                        Err(_) => break,
                    };
                    if let Some(t) = transport.as_mut() {
                        let event: Value = serde_json::from_str(&payload).unwrap_or(Value::Null);
                        if !forwardable(&event) { continue; }
                        if send_json(t, &out, &json!({"event": event})).await.is_err() { break; }
                    }
                }
                Ok(id) = revoked.recv() => {
                    if device.as_deref() == Some(id.as_str()) { break; }
                }
            }
        }
        if let Some(dev) = device {
            if foreground {
                secure.set_foreground(&dev, false);
            }
            let mut online = secure.online.lock().unwrap();
            if let Some(n) = online.get_mut(&dev) {
                *n = n.saturating_sub(1);
            }
        }
    });
}

/// Only conversation traffic goes to phones — not screen-context, voice or
/// window chatter that also rides `app-event`.
fn forwardable(event: &Value) -> bool {
    event.get("conversationId").is_some()
        || matches!(
            event.get("type").and_then(Value::as_str),
            Some(
                "conversation_updated"
                    | "conversation_created"
                    | "conversation_deleted"
                    | "resync"
                    | "draft_updated"
                    | "workspaces_updated"
            )
        )
}

pub(crate) async fn send_json(
    t: &mut snow::TransportState,
    out: &mpsc::Sender<Vec<u8>>,
    value: &Value,
) -> Result<(), ()> {
    for frame in encode_json(t, value)? {
        out.send(frame).await.map_err(|_| ())?;
    }
    Ok(())
}

/// One JSON message as the Noise transport frames that carry it.
pub(crate) fn encode_json(t: &mut snow::TransportState, value: &Value) -> Result<Vec<Vec<u8>>, ()> {
    let mut frames = Vec::new();
    let mut bytes = serde_json::to_vec(value).map_err(|_| ())?;
    let mut flags = 0u8;
    if bytes.len() > COMPRESS_OVER {
        if let Some(packed) = deflate(&bytes).filter(|p| p.len() < bytes.len()) {
            bytes = packed;
            flags |= FLAG_DEFLATE;
        }
    }
    let mut chunks = bytes.chunks(CHUNK).peekable();
    if chunks.peek().is_none() {
        return Ok(frames);
    }
    while let Some(chunk) = chunks.next() {
        let mut plain = Vec::with_capacity(chunk.len() + 1);
        plain.push(
            flags
                | if chunks.peek().is_none() {
                    FLAG_LAST
                } else {
                    0
                },
        );
        plain.extend_from_slice(chunk);
        let mut buf = vec![0u8; plain.len() + 16];
        let n = t.write_message(&plain, &mut buf).map_err(|_| ())?;
        buf.truncate(n);
        frames.push(buf);
    }
    Ok(frames)
}

pub(crate) fn deflate(bytes: &[u8]) -> Option<Vec<u8>> {
    use std::io::Write;
    let mut enc = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::fast());
    enc.write_all(bytes).ok()?;
    enc.finish().ok()
}

pub(crate) fn inflate(bytes: &[u8]) -> Option<Vec<u8>> {
    use std::io::Read;
    let mut out = Vec::new();
    flate2::read::DeflateDecoder::new(bytes)
        .take(MAX_MESSAGE as u64)
        .read_to_end(&mut out)
        .ok()?;
    Some(out)
}

pub fn mac_name() -> String {
    std::process::Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Mac".into())
}

// ── Relay client ───────────────────────────────────────────────────────────

const RELAY_OPEN: u8 = 1;
const RELAY_DATA: u8 = 2;
const RELAY_CLOSE: u8 = 3;
const CID_LEN: usize = 16;
/// A proxy or a network change can leave a socket open that never answers.
/// Bound the dial, and the silence between the relay's pongs, so the loop
/// always gets to reconnect.
const RELAY_CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
const RELAY_PING_EVERY: Duration = Duration::from_secs(25);
const RELAY_SILENCE_LIMIT: Duration = Duration::from_secs(70);
const RELAY_SEND_TIMEOUT: Duration = Duration::from_secs(20);

/// Awaits one relay step, giving up after `limit` so it can't stall the loop.
async fn bounded<T, E: std::fmt::Display>(
    limit: Duration,
    step: impl std::future::Future<Output = Result<T, E>>,
) -> Result<T, String> {
    match tokio::time::timeout(limit, step).await {
        Ok(r) => r.map_err(|e| e.to_string()),
        Err(_) => Err("timed out".into()),
    }
}

/// Holds this Mac's room on the relay open, reconnecting with backoff, and
/// runs one [`Session`] per phone the relay announces.
pub async fn run_relay(app: AppHandle, web: crate::remote::WebState) {
    let secure = app.state::<Arc<SecureState>>().inner().clone();
    let mut backoff = Duration::from_secs(1);
    loop {
        let url = {
            let state = app.state::<AppState>();
            secure.relay_url(&state.store)
        };
        let full = format!(
            "{url}/v1/server?sid={}&key={}",
            secure.server_id, secure.relay_key
        );
        *secure.relay.lock().unwrap() = RelayStatus {
            url: url.clone(),
            connected: false,
            error: None,
        };
        let dial = bounded(
            RELAY_CONNECT_TIMEOUT,
            tokio_tungstenite::connect_async(full.as_str()),
        )
        .await;
        match dial {
            Ok((ws, _)) => {
                tracing::info!("remote: relay connected ({url})");
                secure.relay.lock().unwrap().connected = true;
                backoff = Duration::from_secs(1);
                let reason = relay_loop(&app, &web, ws).await;
                tracing::info!("remote: relay disconnected: {reason}");
                *secure.relay.lock().unwrap() = RelayStatus {
                    url,
                    connected: false,
                    error: Some(reason),
                };
            }
            Err(e) => {
                tracing::warn!("remote: relay connect failed: {e}");
                *secure.relay.lock().unwrap() = RelayStatus {
                    url,
                    connected: false,
                    error: Some(e),
                };
            }
        }
        tokio::time::sleep(backoff).await;
        backoff = (backoff * 2).min(Duration::from_secs(30));
    }
}

async fn relay_loop(
    app: &AppHandle,
    web: &crate::remote::WebState,
    ws: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
) -> String {
    use tokio_tungstenite::tungstenite::Message;
    let (mut sink, mut stream) = ws.split();
    let (out_tx, mut out_rx) = mpsc::channel::<Vec<u8>>(256);
    let mut sessions: HashMap<[u8; CID_LEN], mpsc::Sender<Vec<u8>>> = HashMap::new();
    let mut ping = tokio::time::interval(RELAY_PING_EVERY);
    let mut last_heard = Instant::now();
    loop {
        tokio::select! {
            msg = stream.next() => {
                last_heard = Instant::now();
                let bytes = match msg {
                    Some(Ok(Message::Binary(b))) => b,
                    Some(Ok(Message::Close(f))) => return format!("closed {:?}", f.map(|f| f.code)),
                    Some(Ok(_)) => continue,
                    Some(Err(e)) => return e.to_string(),
                    None => return "stream ended".into(),
                };
                if bytes.len() < 1 + CID_LEN { continue; }
                let mut cid = [0u8; CID_LEN];
                cid.copy_from_slice(&bytes[1..1 + CID_LEN]);
                match bytes[0] {
                    RELAY_OPEN => {
                        let (in_tx, in_rx) = mpsc::channel::<Vec<u8>>(64);
                        let (sess_out, mut sess_rx) = mpsc::channel::<Vec<u8>>(64);
                        sessions.insert(cid, in_tx);
                        spawn_session(app.clone(), web.clone(), in_rx, sess_out);
                        // Tag the session's outbound frames with its client id.
                        let out = out_tx.clone();
                        host::async_runtime::spawn(async move {
                            while let Some(payload) = sess_rx.recv().await {
                                let mut f = Vec::with_capacity(1 + CID_LEN + payload.len());
                                f.push(RELAY_DATA);
                                f.extend_from_slice(&cid);
                                f.extend_from_slice(&payload);
                                if out.send(f).await.is_err() { return; }
                            }
                            // Session ended on our side: hang up that phone.
                            let mut f = vec![RELAY_CLOSE];
                            f.extend_from_slice(&cid);
                            let _ = out.send(f).await;
                        });
                    }
                    RELAY_DATA => {
                        if let Some(tx) = sessions.get(&cid) {
                            // A session that stops reading loses its phone, not
                            // the whole relay link.
                            let data = bytes[1 + CID_LEN..].to_vec();
                            if bounded(RELAY_SEND_TIMEOUT, tx.send(data)).await.is_err() {
                                sessions.remove(&cid);
                            }
                        }
                    }
                    RELAY_CLOSE => { sessions.remove(&cid); }
                    _ => {}
                }
            }
            Some(frame) = out_rx.recv() => {
                if let Err(e) = bounded(RELAY_SEND_TIMEOUT, sink.send(Message::Binary(frame))).await {
                    return e;
                }
            }
            _ = ping.tick() => {
                if last_heard.elapsed() > RELAY_SILENCE_LIMIT {
                    return "relay stopped answering".into();
                }
                if let Err(e) = bounded(RELAY_SEND_TIMEOUT, sink.send(Message::Ping(Vec::new()))).await {
                    return e;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A relay (or proxy) that accepts the socket and then says nothing must
    /// fail the dial, so `run_relay` gets to retry.
    #[tokio::test]
    async fn silent_relay_fails_the_dial() {
        let silent = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}/v1/server", silent.local_addr().unwrap());
        let accept = tokio::spawn(async move {
            let _held = silent.accept().await.unwrap();
            std::future::pending::<()>().await;
        });
        let dial = tokio::time::timeout(
            Duration::from_secs(5),
            bounded(
                Duration::from_millis(300),
                tokio_tungstenite::connect_async(url.as_str()),
            ),
        )
        .await
        .expect("dial hung");
        assert_eq!(dial.err().as_deref(), Some("timed out"));
        accept.abort();
    }

    #[test]
    fn public_key_matches_generated() {
        let kp = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .generate_keypair()
            .unwrap();
        assert_eq!(public_key(&kp.private).unwrap(), kp.public);
    }

    #[test]
    fn nk_handshake_and_chunking() {
        let kp = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .generate_keypair()
            .unwrap();
        let mut init = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .remote_public_key(&kp.public)
            .unwrap()
            .prologue(PROLOGUE)
            .unwrap()
            .build_initiator()
            .unwrap();
        let mut resp = snow::Builder::new(NOISE_PARAMS.parse().unwrap())
            .local_private_key(&kp.private)
            .unwrap()
            .prologue(PROLOGUE)
            .unwrap()
            .build_responder()
            .unwrap();
        let mut a = vec![0u8; NOISE_MAX];
        let mut b = vec![0u8; NOISE_MAX];
        let n = init.write_message(&[], &mut a).unwrap();
        resp.read_message(&a[..n], &mut b).unwrap();
        let n = resp.write_message(&[], &mut a).unwrap();
        init.read_message(&a[..n], &mut b).unwrap();
        let mut ti = init.into_transport_mode().unwrap();
        let mut tr = resp.into_transport_mode().unwrap();

        let big = json!({"x": "y".repeat(200_000)});
        let (tx, mut rx) = mpsc::channel(16);
        let rt = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        rt.block_on(async { send_json(&mut tr, &tx, &big).await.unwrap() });
        drop(tx);
        let mut whole = Vec::new();
        let mut frames = 0;
        while let Ok(f) = rx.try_recv() {
            frames += 1;
            let mut buf = vec![0u8; f.len()];
            let n = ti.read_message(&f, &mut buf).unwrap();
            whole.extend_from_slice(&buf[1..n]);
            if buf[0] & FLAG_LAST != 0 {
                assert!(buf[0] & FLAG_DEFLATE != 0);
                break;
            }
        }
        // 200 KB of one repeated letter deflates to a single frame.
        assert_eq!(frames, 1);
        let whole = inflate(&whole).unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&whole).unwrap(), big);
    }

    #[test]
    fn secret_compare() {
        assert!(same("abc", "abc"));
        assert!(!same("abc", "abd"));
        assert!(!same("abc", "ab"));
    }
}
