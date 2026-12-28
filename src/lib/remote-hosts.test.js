import { describe, expect, test } from "bun:test";
import { isRemote, machineFolders, nsConversation, nsEvent, nsFiles, onMachine, parseRemote, remoteRef } from "./remote-hosts.ts";
import { workspaceName } from "./paths.ts";
import { groupByWorkspace } from "../components/sidebar/workspace-grouping.tsx";

const HOST = "0123456789abcdef0123456789abcdef";

describe("remote host refs", () => {
  test("round-trip ids and folders, including colons in the path", () => {
    const ref = remoteRef(HOST, "/Users/x/a:b");
    expect(isRemote(ref)).toBe(true);
    expect(parseRemote(ref)).toEqual({ hostId: HOST, local: "/Users/x/a:b" });
    expect(parseRemote("/Users/x/a")).toBe(null);
    expect(parseRemote("rh:short:x")).toBe(null);
  });

  test("folder labels drop the host prefix", () => {
    expect(workspaceName(remoteRef(HOST, "/Users/x/cetus"))).toBe("cetus");
  });

  test("events are namespaced; host-only events are dropped", () => {
    const ev = nsEvent(HOST, { type: "pi_event", conversationId: "c1", event: { type: "agent_end" } });
    expect(ev.conversationId).toBe(remoteRef(HOST, "c1"));
    expect(nsEvent(HOST, { type: "pi_event", conversationId: "c1", event: { type: "cli_rate_limit" } })).toBe(null);
    expect(nsEvent(HOST, { type: "draft_updated" })).toBe(null);
    expect(nsEvent(HOST, { type: "conversation_deleted", id: "c2" }).id).toBe(remoteRef(HOST, "c2"));
    const upd = nsEvent(HOST, { type: "conversation_updated", conversation: { id: "c3", workspaceDir: "/w" } });
    expect(upd.conversation.id).toBe(remoteRef(HOST, "c3"));
    expect(upd.conversation.workspaceDir).toBe(remoteRef(HOST, "/w"));
    expect(upd.conversation.hostId).toBe(HOST);
  });

  test("files a host hands over point at that host, live and in history", () => {
    const art = { kind: "artifact", artifactKind: "image", path: "/w/a.png", snapshotPath: "/s/a.png", name: "a.png" };
    const want = { ...art, path: remoteRef(HOST, "/w/a.png"), snapshotPath: remoteRef(HOST, "/s/a.png") };
    const plain = { role: "user", content: "hi" };
    const history = [plain, { role: "toolResult", details: { kind: "artifact_collection", artifacts: [art] } }];
    const mapped = nsFiles(HOST, history);
    expect(mapped[1].details.artifacts).toEqual([want]);
    expect(mapped[0]).toBe(plain);
    expect(nsFiles(HOST, mapped)).toEqual(mapped);
    expect(nsFiles(HOST, { ...art, snapshotPath: null }).snapshotPath).toBe(null);
    const ev = nsEvent(HOST, {
      type: "pi_event",
      conversationId: "c1",
      event: { type: "tool_execution_end", result: { details: art } },
    });
    expect(ev.event.result.details).toEqual(want);
  });

  test("remote chats group under their own folders after local ones", () => {
    const local = { id: "a", workspaceDir: "/local", createdAt: 1 };
    const remote = nsConversation(HOST, { id: "b", workspaceDir: "/local", createdAt: 2 });
    const groups = groupByWorkspace([local, remote], [], [], "/default");
    expect(groups.map((g) => g.dir)).toEqual(["/default", "/local", remoteRef(HOST, "/local")]);
  });
});

describe("the Mac being shown", () => {
  const layouts = {
    [HOST]: {
      defaultWorkspace: remoteRef(HOST, "/Users/y/cetus"),
      dirs: [remoteRef(HOST, "/Users/y/repo")],
      hiddenChats: [],
    },
  };

  test("this Mac lists only its own folders", () => {
    const local = ["/Users/x/repo", remoteRef(HOST, "/Users/y/repo")];
    expect(machineFolders({ machine: null, layouts }, "/Users/x/cetus", local)).toEqual({
      defaultWorkspace: "/Users/x/cetus",
      dirs: ["/Users/x/repo"],
    });
  });

  test("another Mac brings its own Chat folder and list", () => {
    const shown = machineFolders({ machine: HOST, layouts }, "/Users/x/cetus", ["/Users/x/repo"]);
    expect(shown.defaultWorkspace).toBe(layouts[HOST].defaultWorkspace);
    expect(shown.dirs).toEqual(layouts[HOST].dirs);
  });

  test("never falls back to a local folder while its layout loads", () => {
    const shown = machineFolders({ machine: HOST, layouts: {} }, "/Users/x/cetus", ["/Users/x/repo"]);
    expect(onMachine(shown.defaultWorkspace, HOST)).toBe(true);
    expect(shown.dirs).toEqual([]);
  });

  test("a chat belongs to exactly one Mac", () => {
    expect(onMachine("c1", null)).toBe(true);
    expect(onMachine("c1", HOST)).toBe(false);
    expect(onMachine(remoteRef(HOST, "c1"), HOST)).toBe(true);
    expect(onMachine(remoteRef(HOST, "c1"), null)).toBe(false);
  });
});
