// Cetus only opens threads and passes them the user's follow-ups; nothing a
// thread does is written back into Cetus's conversation (the user reads each
// thread on its card).
import { describe, expect, mock, test } from "bun:test";

// --- the hook: a thread's turn ending appends nothing to Cetus ---------------

const sendPrompt = mock(async () => {});
const appListeners = [];
const replies = [];
mock.module("@/lib/api", () => ({
  api: {
    sendPrompt,
    coordinatorCliRespond: async (_rid, value) => replies.push(JSON.parse(value)),
    getThreadManager: async () => ({ backend: "claude-code", cliModel: "", cliEffort: "" }),
    coordinatorRegistry: async () => ({ coordinators: {}, threads: {} }),
    coordinatorLinkThread: async (tid, coordId) => ({
      coordinators: { "/repo": coordId },
      threads: { [tid]: coordId },
    }),
    coordinatorPlace: async (id, placement) => ({
      coordinators: { "/repo": "cetus" },
      threads: {},
      placement: { [id]: placement },
    }),
  },
  onAppEvent: async (fn) => {
    appListeners.push(fn);
    return () => {};
  },
}));
mock.module("@/lib/chat-store", () => ({ loadCachedMessages: async () => null }));
mock.module("@/app/home/home-utils", () => ({ mergeConversation: (cs) => cs }));
mock.module("./home-utils", () => ({ mergeConversation: (cs) => cs }));
// Effects run on "mount", refs are plain objects: enough to drive the hook
// outside React.
const fakeReact = {
  useEffect: (fn) => void fn(),
  useRef: (v) => ({ current: v }),
  useCallback: (fn) => fn,
  useMemo: (fn) => fn(),
  useDebugValue: () => {},
  useSyncExternalStore: (_subscribe, get) => get(),
};
mock.module("react", () => ({ ...fakeReact, default: fakeReact }));

describe("useCoordinator", () => {
  test("a thread finishing, failing or asking the user writes nothing into Cetus", async () => {
    const { useCoordinator } = await import("../app/home/use-coordinator.tsx");
    const { useCoordinatorStore } = await import("./coordinator.ts");
    const { create } = await import("zustand");

    const chatStore = create(() => ({
      streamingIds: new Set(),
      controlRequests: {},
      backgroundTasks: {},
      chats: {},
    }));
    const conversations = [
      { id: "cetus", workspaceDir: "/repo", title: "Cetus", backend: "claude-code" },
    ];
    const enqueueMessage = mock(() => {});
    const createThread = mock(async (_text, _att, _dir, opts) => {
      conversations.push({ id: "t1", workspaceDir: "/repo", title: "Fix it", backend: "codex" });
      await opts.beforeSend("t1");
      return "t1";
    });
    useCoordinator({
      chatStore,
      conversationsRef: { current: conversations },
      setConversations: () => {},
      createThread,
      enqueueMessage,
      defaultBackendRef: { current: "codex" },
    });

    // The manager starts a thread with `cetus thread start`.
    replies.length = 0;
    for (const fn of appListeners) {
      fn({
        type: "coordinator_tool_request",
        conversationId: "cetus",
        requestId: "r1",
        params: { op: "start", task: "Fix the login bug" },
      });
    }
    await new Promise((r) => setTimeout(r, 10));
    expect(replies[0]).toMatchObject({ ok: true, thread_id: "t1" });
    useCoordinatorStore.getState().setRegistry({
      coordinators: { "/repo": "cetus" },
      threads: { t1: "cetus" },
    });

    // The thread works, asks the user something, then finishes and errors.
    chatStore.setState({ streamingIds: new Set(["t1"]) });
    chatStore.setState({ controlRequests: { t1: [{ toolName: "AskUserQuestion", input: {} }] } });
    chatStore.setState({ controlRequests: {} });
    chatStore.setState({
      streamingIds: new Set(),
      chats: { t1: { messages: [{ role: "assistant", blocks: [{ kind: "text", text: "Done." }] }] } },
    });
    chatStore.setState({ chats: { t1: { error: "boom", messages: [] } } });
    await new Promise((r) => setTimeout(r, 1700));

    expect(sendPrompt).not.toHaveBeenCalled();
    expect(enqueueMessage).not.toHaveBeenCalled();
  });

  test("a session the user starts from Cetus's composer is a thread before it is sent", async () => {
    const { useCoordinator } = await import("../app/home/use-coordinator.tsx");
    const { threadTester, useCoordinatorStore } = await import("./coordinator.ts");
    let placedFirst = false;
    const { startDirect } = useCoordinator({
      chatStore: { getState: () => ({}) },
      conversationsRef: { current: [{ id: "cetus", workspaceDir: "/repo" }] },
      setConversations: () => {},
      createThread: async (_text, _att, _dir, opts) => {
        await opts.beforeSend("mine");
        placedFirst = threadTester(useCoordinatorStore.getState().registry)("mine");
        return "mine";
      },
      enqueueMessage: () => {},
      defaultBackendRef: { current: "codex" },
    });
    await startDirect("cetus", "do it", [], { backend: "codex" });
    expect(placedFirst).toBe(true);
  });

  test("a folder's new manager is shown on the runtime registering put it on", async () => {
    const { useCoordinator } = await import("../app/home/use-coordinator.tsx");
    const { api } = await import("@/lib/api");
    Object.assign(api, {
      newConversation: async () => ({ id: "m", backend: "codex" }),
      renameConversation: async () => {},
      coordinatorRegister: async (dir, id) => ({ coordinators: { [dir]: id }, threads: {} }),
      getConversation: async () => ({ id: "m", backend: "opencode" }),
    });
    const { mergeConversation } = await import("@/app/home/home-utils");
    expect(mergeConversation([], {})).toEqual([]);
    const { ensureCoordinator } = useCoordinator({
      chatStore: { getState: () => ({}) },
      conversationsRef: { current: [] },
      setConversations: () => {},
      createThread: async () => "",
      enqueueMessage: () => {},
      defaultBackendRef: { current: "codex" },
    });
    expect(await ensureCoordinator("/new")).toBe("m");
  });
});
