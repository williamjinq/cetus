import { describe, expect, test } from "bun:test";
import { chatReducer, emptyChatState } from "./chat-state.ts";

const tool = { kind: "tool_use", id: "t1", name: "Bash", args: {}, result: null, streaming: false };
const cached = (...messages) => ({
  ...emptyChatState,
  messages: messages.map((m, i) => ({ key: `k${i}`, createdAt: i, ...m })),
});
const user = { role: "user", blocks: [{ kind: "text", text: "go" }] };
const pi = (state, event) => chatReducer(state, { type: "pi_event", event });
const delta = (state, contentIndex, text) =>
  pi(state, { type: "message_update", assistantMessageEvent: { type: "text_delta", contentIndex, delta: text } });

describe("resume_run", () => {
  test("continues the cached turn: tools settle, text lands, the end closes it", () => {
    let s = chatReducer(cached(user, { role: "assistant", blocks: [tool] }), { type: "resume_run" });
    expect(s.isStreaming).toBe(true);
    s = pi(s, { type: "tool_execution_end", toolCallId: "t1", result: { content: [{ type: "text", text: "ok" }] }, isError: false });
    s = delta(s, 1, "done");
    expect(s.messages).toHaveLength(2);
    expect(s.messages[1].blocks[0].result.content[0].text).toBe("ok");
    expect(s.messages[1].blocks[1].text).toBe("done");
    s = pi(s, { type: "agent_end" });
    expect(s.isStreaming).toBe(false);
    expect(s.error).toBeNull();
  });

  test("opens a reply when only the prompt was cached", () => {
    const s = delta(chatReducer(cached(user), { type: "resume_run" }), 0, "hi");
    expect(s.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(s.messages[1].blocks[0].text).toBe("hi");
  });

  test("leaves a live run and an empty chat alone", () => {
    const live = { ...cached(user), isStreaming: true };
    expect(chatReducer(live, { type: "resume_run" })).toBe(live);
    expect(chatReducer(emptyChatState, { type: "resume_run" })).toBe(emptyChatState);
  });
});
