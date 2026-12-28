# cetus-bridge

Runs coding-agent CLIs (Claude Code, Codex, and ACP agents) for a host app.

- `cli_agent`: one persistent session per conversation, translated into one event shape
- `remote`: starts the same CLIs on a Remote SSH host
- `worktree`: per-conversation git worktrees
- `bridge`: `RuntimeEvent` and the `EventSink` trait the host implements

App storage, prompts, and UI events live outside this crate, in `backend/src`.

## Verify

From `backend/`:

```sh
cargo test -p cetus-bridge
```
