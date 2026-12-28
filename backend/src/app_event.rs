use serde::Serialize;
use serde_json::Value;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AppEvent {
    PiError {
        #[serde(rename = "conversationId", skip_serializing_if = "Option::is_none")]
        conversation_id: Option<String>,
        message: String,
    },
    PiEvent {
        #[serde(rename = "conversationId", skip_serializing_if = "Option::is_none")]
        conversation_id: Option<String>,
        event: Value,
    },
    /// A conversation row changed out-of-band (e.g. async auto-titling landed).
    /// The frontend merges `conversation` into its sidebar list.
    ConversationUpdated {
        conversation: crate::store::Conversation,
    },
    /// A conversation was permanently deleted out-of-band (e.g. by the
    /// auto-delete sweep over archived chats). The frontend drops it from
    /// every list it holds.
    ConversationDeleted {
        id: String,
    },
    /// A chat was read elsewhere (on the phone). The frontend clears its
    /// in-memory unread dot.
    ConversationRead {
        id: String,
    },
    /// An automation's state advanced (scheduled next-run computed, enabled
    /// toggled, run recorded). The frontend merges `automation` into its list.
    AutomationUpdated {
        automation: Box<crate::automation::Automation>,
    },
    /// An automation was deleted out-of-band (e.g. via the control socket).
    /// The frontend drops it from its list.
    AutomationDeleted {
        id: String,
    },
    /// An automation fired and minted a conversation. The frontend merges the
    /// updated automation and adds the fresh conversation to its lists.
    AutomationFired {
        automation: Box<crate::automation::Automation>,
        conversation: crate::store::Conversation,
    },
    /// An owner changed (created, edited, status, run recorded, report filed).
    OwnerUpdated {
        owner: Box<crate::owner::OwnerView>,
    },
    OwnerDeleted {
        id: String,
    },
    /// An inbox item changed (resolved, delivered).
    OwnerInboxUpdated {
        item: crate::owner::OwnerInboxItem,
    },
    /// An owner filed a new inbox item. Separate from the update so desktop
    /// notifications and phone pushes fire once, on arrival.
    OwnerInboxAdded {
        item: crate::owner::OwnerInboxItem,
        #[serde(rename = "ownerName")]
        owner_name: String,
    },
    /// An owner run minted a conversation and its prompt is being sent. The
    /// frontend adds the conversation and seeds the prompt bubble.
    OwnerRunStarted {
        #[serde(rename = "ownerId")]
        owner_id: String,
        conversation: crate::store::Conversation,
        prompt: String,
    },
    /// Desktop sidebar workspaces changed. Remote surfaces refresh their
    /// folder list when they see this.
    WorkspacesUpdated,
    /// `cetus thread …` is asking the frontend (which owns sessions) to start,
    /// message, list, read, or stop a thread. Answered with
    /// `coordinator_cli_respond`.
    CoordinatorToolRequest {
        #[serde(rename = "conversationId")]
        conversation_id: String,
        #[serde(rename = "requestId")]
        request_id: String,
        params: Value,
    },
}

impl From<crate::bridge::RuntimeEvent> for AppEvent {
    fn from(event: crate::bridge::RuntimeEvent) -> Self {
        use crate::bridge::RuntimeEvent;

        match event {
            RuntimeEvent::Error {
                conversation_id,
                message,
            } => Self::PiError {
                conversation_id,
                message,
            },
            RuntimeEvent::Protocol {
                conversation_id,
                event,
            } => Self::PiEvent {
                conversation_id,
                event,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bridge::RuntimeEvent;
    use serde_json::json;

    #[test]
    fn maps_runtime_protocol_event_to_pi_event() {
        let event = AppEvent::from(RuntimeEvent::Protocol {
            conversation_id: Some("conv-1".to_string()),
            event: json!({ "type": "message_delta" }),
        });

        match event {
            AppEvent::PiEvent {
                conversation_id,
                event,
            } => {
                assert_eq!(conversation_id.as_deref(), Some("conv-1"));
                assert_eq!(event["type"], "message_delta");
            }
            other => panic!("unexpected event: {other:?}"),
        }
    }
}
