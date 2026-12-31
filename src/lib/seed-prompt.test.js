import { expect, test } from "bun:test";

globalThis.window ??= globalThis;
const { useChatStore } = await import("./chat-store.ts");

const echo = { type: "message_start", message: { role: "user", content: [{ type: "text", text: "P" }] } };
const roles = (id) => useChatStore.getState().chats[id].messages.map((m) => m.role);

test("a still-buffered echo is not doubled by the seed", () => {
  useChatStore.getState().piEvent("echo-first", echo);
  useChatStore.getState().seedPrompt("echo-first", "P");
  expect(roles("echo-first")).toEqual(["user"]);
});

test("an echo after the seed is not doubled", async () => {
  useChatStore.getState().seedPrompt("seed-first", "P");
  useChatStore.getState().piEvent("seed-first", echo);
  await new Promise((r) => setTimeout(r, 40));
  expect(roles("seed-first")).toEqual(["user"]);
});
