//! Events the runtime adapters hand to the host app.
//!
//! This module is intentionally product-light: the host decides what an event
//! means (UI update, usage row, title) in its own `EventSink`.

use serde_json::Value;

#[derive(Debug, Clone)]
pub enum RuntimeEvent {
    Error {
        conversation_id: Option<String>,
        message: String,
    },
    Protocol {
        conversation_id: Option<String>,
        event: Value,
    },
}

pub trait EventSink: Send + Sync + 'static {
    fn emit(&self, event: RuntimeEvent);
}
