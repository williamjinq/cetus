//! The trust circle: every device paired with one of your Macs is trusted by
//! all of them.
//!
//! - **Introductions.** The iPhone is paired with several Macs; it asks each
//!   Mac for a fresh pairing link (`mesh.offer`) and hands it to the others
//!   (`mesh.pair`), so they pair with each other without anyone copying a
//!   link. Under the hood that's the same pairing as Settings → Remote →
//!   Other Macs (`remote_hosts::pair_link`).
//! - **Forgetting spreads.** Forgetting a device (Settings → Remote) or a Mac
//!   (Other Macs) records a *mark* — `{id, removed: true, at}` — and sends it
//!   to every paired Mac (`mesh.sync`), which revokes that member too and
//!   passes the mark on. Pairing a member again by hand records a newer
//!   `removed: false` mark; the newest mark per member wins. Marks are also
//!   traded whenever two Macs connect, so a Mac that was asleep catches up.
//!   A forgotten Mac is never offered or introduced again.
//!
//! A member is named by its server id when it's a Mac (`device` then holds
//! the device id it uses as a client), or by its device id when it's a phone.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use host::{AppHandle, Manager};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::remote_secure::SecureState;
use crate::AppState;

const MARKS_SETTING: &str = "remote.mesh.marks";
/// Marks per sync message (abuse guard).
const MAX_MARKS: usize = 512;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mark {
    /// The member: a Mac's server id, or a phone's device id.
    pub id: String,
    /// A Mac's device id as a client of other Macs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device: Option<String>,
    pub removed: bool,
    /// Unix ms; the newest mark per member wins.
    pub at: i64,
}

pub struct Mesh {
    marks: Mutex<HashMap<String, Mark>>,
}

impl Mesh {
    pub fn load(store: &crate::store::Store) -> Self {
        let marks: Vec<Mark> = store
            .get_setting(MARKS_SETTING)
            .ok()
            .flatten()
            .and_then(|v| serde_json::from_str(&v).ok())
            .unwrap_or_default();
        Self {
            marks: Mutex::new(marks.into_iter().map(|m| (m.id.clone(), m)).collect()),
        }
    }

    fn save(&self, store: &crate::store::Store) {
        let list: Vec<Mark> = self.marks.lock().unwrap().values().cloned().collect();
        let _ = store.set_setting(
            MARKS_SETTING,
            &serde_json::to_string(&list).unwrap_or_default(),
        );
    }

    pub fn is_removed(&self, id: &str) -> bool {
        self.marks
            .lock()
            .unwrap()
            .get(id)
            .is_some_and(|m| m.removed)
    }

    fn all(&self) -> Vec<Mark> {
        self.marks.lock().unwrap().values().cloned().collect()
    }

    /// Keeps the marks newer than what we have; returns those.
    fn merge(&self, incoming: Vec<Mark>) -> Vec<Mark> {
        let mut marks = self.marks.lock().unwrap();
        let mut taken = Vec::new();
        for m in incoming {
            if m.id.is_empty() || m.id.len() > 128 {
                continue;
            }
            let newer = marks.get(&m.id).map_or(true, |old| m.at > old.at);
            if newer {
                marks.insert(m.id.clone(), m.clone());
                taken.push(m);
            }
        }
        taken
    }
}

fn mesh(app: &AppHandle) -> Arc<Mesh> {
    app.state::<Arc<Mesh>>().inner().clone()
}

fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Whether a mark names this Mac itself; those are never applied here.
fn is_self(app: &AppHandle, m: &Mark) -> bool {
    let own = app.state::<Arc<SecureState>>().server_id.clone();
    let client = crate::remote_hosts::client_device_id(app);
    m.id == own || m.id == client || m.device.as_deref() == Some(client.as_str())
}

/// Applies marks we just accepted, then passes them on.
fn accept(app: &AppHandle, marks: Vec<Mark>) {
    let marks: Vec<Mark> = marks.into_iter().filter(|m| !is_self(app, m)).collect();
    if marks.is_empty() {
        return;
    }
    let state = app.state::<AppState>();
    let secure = app.state::<Arc<SecureState>>();
    for m in marks.iter().filter(|m| m.removed) {
        tracing::info!("remote mesh: forgetting {}", m.id);
        secure.revoke_member(&state.store, &m.id, m.device.as_deref());
        crate::remote_hosts::drop_host(app, &m.id);
    }
    // Only marks new to us travel on, so a broadcast dies out once every
    // Mac has it.
    crate::remote_hosts::notify_all(app, "mesh.sync", json!({ "marks": marks }));
}

fn record(app: &AppHandle, mark: Mark) {
    let m = mesh(app);
    let taken = m.merge(vec![mark]);
    m.save(&app.state::<AppState>().store);
    accept(app, taken);
}

/// Settings → Remote → Forget on a device: forget it on every Mac.
pub fn forget_device(app: &AppHandle, device_id: &str) {
    let secure = app.state::<Arc<SecureState>>();
    let mark = match secure.device_server_id(device_id) {
        Some(sid) => Mark {
            id: sid,
            device: Some(device_id.to_string()),
            removed: true,
            at: now(),
        },
        None => Mark {
            id: device_id.to_string(),
            device: None,
            removed: true,
            at: now(),
        },
    };
    // Revoke here even if the mark is somehow not newer.
    secure.revoke_member(&app.state::<AppState>().store, &mark.id, Some(device_id));
    record(app, mark);
}

/// Other Macs → Remove: forget that Mac on every Mac.
pub fn forget_host(app: &AppHandle, server_id: &str) {
    let device = app.state::<Arc<SecureState>>().device_for_server(server_id);
    record(
        app,
        Mark {
            id: server_id.to_string(),
            device,
            removed: true,
            at: now(),
        },
    );
}

/// A Mac paired by hand: lift a forget mark, if any.
pub fn revive_host(app: &AppHandle, server_id: &str) {
    if mesh(app).is_removed(server_id) {
        record(
            app,
            Mark {
                id: server_id.to_string(),
                device: None,
                removed: false,
                at: now(),
            },
        );
    }
}

/// A device paired by hand with this Mac (QR or link): lift its forget mark.
pub fn revive_device(app: &AppHandle, device_id: &str) {
    let member = app
        .state::<Arc<SecureState>>()
        .device_server_id(device_id)
        .unwrap_or_else(|| device_id.to_string());
    if mesh(app).is_removed(&member) {
        record(
            app,
            Mark {
                id: member,
                device: Some(device_id.to_string()),
                removed: false,
                at: now(),
            },
        );
    }
}

/// On connecting to a paired Mac: send it our marks, take its newer ones.
pub fn sync_with(app: &AppHandle, host_id: &str) {
    let app = app.clone();
    let host_id = host_id.to_string();
    host::async_runtime::spawn(async move {
        let marks = mesh(&app).all();
        let Ok(reply) =
            crate::remote_hosts::call(&app, &host_id, "mesh.sync", json!({ "marks": marks })).await
        else {
            // Older Cetus without the circle, or it went away.
            return;
        };
        receive(&app, &reply["marks"]);
    });
}

fn receive(app: &AppHandle, marks: &Value) {
    let Ok(incoming) = serde_json::from_value::<Vec<Mark>>(marks.clone()) else {
        return;
    };
    let incoming: Vec<Mark> = incoming.into_iter().take(MAX_MARKS).collect();
    let m = mesh(app);
    let taken = m.merge(incoming);
    if taken.is_empty() {
        return;
    }
    m.save(&app.state::<AppState>().store);
    accept(app, taken);
}

/// `mesh.*` requests from a paired device (phone or Mac).
pub async fn rpc(app: &AppHandle, method: &str, params: Value) -> Result<Value, String> {
    let own = app.state::<Arc<SecureState>>().server_id.clone();
    match method {
        // Who this Mac is linked to, so the iPhone knows whom to introduce.
        "mesh.status" => {
            let hosts: Vec<Value> = crate::remote_hosts::link_states(app)
                .into_iter()
                .map(|(id, status)| json!({ "id": id, "status": status }))
                .collect();
            Ok(json!({ "serverId": own, "hosts": hosts }))
        }
        // A pairing link for the Mac named in `for`.
        "mesh.offer" => {
            let target = params["for"].as_str().unwrap_or("");
            if target.len() != 32 {
                return Err("missing for".into());
            }
            if target == own {
                return Err("That's this Mac.".into());
            }
            if mesh(app).is_removed(target) {
                return Err("That Mac was removed from your Macs. Pair it again by hand.".into());
            }
            let app = app.clone();
            let link =
                tokio::task::spawn_blocking(move || crate::remote::current_pairing_link(&app))
                    .await
                    .map_err(|e| e.to_string())?;
            Ok(json!({ "link": link }))
        }
        // Pair with another Mac from its link (unless we already are).
        "mesh.pair" => {
            let link = params["link"].as_str().ok_or("missing link")?;
            let sid = crate::remote_hosts::link_server_id(link)?;
            if mesh(app).is_removed(&sid) {
                return Err("That Mac was removed from your Macs. Pair it again by hand.".into());
            }
            let linked = crate::remote_hosts::link_states(app)
                .into_iter()
                .any(|(id, status)| id == sid && status != "unpaired");
            if linked {
                return Ok(json!({ "paired": false }));
            }
            let host = crate::remote_hosts::pair_link(app, link).await?;
            Ok(json!({ "paired": true, "name": host.name }))
        }
        // Trade marks: take the caller's newer ones, answer with ours.
        "mesh.sync" => {
            receive(app, &params["marks"]);
            Ok(json!({ "marks": mesh(app).all() }))
        }
        _ => Err(format!("unknown method {method}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mark(id: &str, removed: bool, at: i64) -> Mark {
        Mark {
            id: id.into(),
            device: None,
            removed,
            at,
        }
    }

    #[test]
    fn newest_mark_wins() {
        let m = Mesh {
            marks: Mutex::new(HashMap::new()),
        };
        assert_eq!(m.merge(vec![mark("a", true, 10)]).len(), 1);
        assert!(m.is_removed("a"));
        // Older or equal: ignored, so a rebroadcast dies out.
        assert!(m.merge(vec![mark("a", false, 5)]).is_empty());
        assert!(m.merge(vec![mark("a", true, 10)]).is_empty());
        assert!(m.is_removed("a"));
        // Re-paired later: lifted.
        assert_eq!(m.merge(vec![mark("a", false, 20)]).len(), 1);
        assert!(!m.is_removed("a"));
    }
}
