-- Side chats: questions asked next to a chat while its agent keeps working.
-- Each is an ordinary conversation row; a row here ties it to the chat it was
-- opened from and keeps it out of every chat list. Additive.

CREATE TABLE IF NOT EXISTS side_chats (
    conversation_id TEXT PRIMARY KEY,
    parent_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_side_chats_parent ON side_chats (parent_id);
