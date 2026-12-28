"use client";

// Chats on other Macs. This Mac pairs with another Mac's Cetus (Settings →
// Remote → Other Macs) and the Rust side (backend/src/remote_hosts.rs) keeps
// an encrypted session to each one. Here we fold those hosts' chats into the
// local lists: a remote chat's id and folder are namespaced as
// `rh:<hostId>:<id>` so every existing store, cache and sidebar keyed by
// conversation id or workspace dir keeps working unchanged, and api.ts routes
// calls on such ids to the host instead of the local backend.

import { create } from "zustand";
import { invoke } from "@/lib/host/core";
import { isHost } from "@/lib/host/bridge";
import { listen } from "@/lib/host/event";
import type { AppEvent, Conversation, PiMessage } from "@/lib/types";

const REF = /^rh:([0-9a-f]{32}):([\s\S]*)$/;

export type RemoteVia = "lan" | "tailscale" | "relay";

export interface RemoteHost {
  id: string;
  name: string;
  status: "connecting" | "online" | "offline" | "unpaired";
  via: RemoteVia | null;
  error: string | null;
  pairedAt: number;
  lastSeenAt: number;
  latencyMs: number | null;
}

/** A host's sidebar layout, as its own Cetus orders it (namespaced dirs). */
export interface RemoteLayout {
  defaultWorkspace: string;
  dirs: string[];
  hiddenChats: string[];
}

/** `rh:<host>:<local>` for a remote conversation id or folder. */
export function remoteRef(hostId: string, local: string): string {
  return `rh:${hostId}:${local}`;
}

export function parseRemote(ref: string | null | undefined): { hostId: string; local: string } | null {
  if (!ref) return null;
  const m = REF.exec(ref);
  return m ? { hostId: m[1], local: m[2] } : null;
}

export function isRemote(ref: string | null | undefined): boolean {
  return !!ref && ref.startsWith("rh:");
}

function need(ref: string): { hostId: string; local: string } {
  const p = parseRemote(ref);
  if (!p) throw new Error(`not a remote id: ${ref}`);
  return p;
}

// --- Host list --------------------------------------------------------------

interface RemoteHostsState {
  hosts: RemoteHost[];
  layouts: Record<string, RemoteLayout>;
}

export const useRemoteHosts = create<RemoteHostsState>(() => ({
  hosts: [],
  layouts: {},
}));

export function hostName(hostId: string): string {
  return useRemoteHosts.getState().hosts.find((h) => h.id === hostId)?.name ?? "Mac";
}

const resyncListeners = new Set<(hostId: string) => void>();

/** Fires when a host (re)connects or asks for a refetch, and when the paired
 *  host list changes — callers refetch their lists. */
export function onRemoteResync(fn: (hostId: string) => void): () => void {
  resyncListeners.add(fn);
  return () => resyncListeners.delete(fn);
}

function fireResync(hostId: string) {
  for (const fn of resyncListeners) {
    try {
      fn(hostId);
    } catch (e) {
      console.error(e);
    }
  }
}

let started = false;

/** Load paired hosts and follow their status. Idempotent. */
export function startRemoteHosts() {
  if (started || !isHost()) return;
  started = true;
  const apply = (hosts: RemoteHost[]) => {
    const before = useRemoteHosts.getState().hosts;
    useRemoteHosts.setState({ hosts });
    const known = new Set(before.map((h) => h.id));
    const now = new Set(hosts.map((h) => h.id));
    // Added or removed hosts change the merged list.
    if (hosts.some((h) => !known.has(h.id)) || before.some((h) => !now.has(h.id))) {
      fireResync("");
    }
    // Hosts coming online fire their own `resync` push.
  };
  invoke<RemoteHost[]>("remote_hosts_list").then(apply).catch(() => {});
  void listen<RemoteHost[]>("remote-hosts-changed", (e) => apply(e.payload));
}

export const remoteHosts = {
  list: () => invoke<RemoteHost[]>("remote_hosts_list"),
  pair: (link: string) => invoke<RemoteHost>("remote_hosts_pair", { link }),
  remove: (id: string) => invoke<RemoteHost[]>("remote_hosts_remove", { id }),
  reconnect: (id: string) => invoke<void>("remote_hosts_reconnect", { id }),
};

function rpc<T>(hostId: string, method: string, params?: Record<string, unknown>): Promise<T> {
  return invoke<T>("remote_hosts_rpc", { hostId, method, params: params ?? null });
}

// --- Namespacing ------------------------------------------------------------

export function nsConversation(hostId: string, c: Conversation): Conversation {
  return {
    ...c,
    id: remoteRef(hostId, c.id),
    workspaceDir: remoteRef(hostId, c.workspaceDir),
    hostId,
  };
}

/** Stream events of a chat already folded into a snapshot by `get` (seq ≤
 *  this) are dropped when they arrive late. */
const replayedSeq = new Map<string, number>();

/** Maps a host's pushed `app-event` into this Mac's id space, or null for
 *  events that only make sense on the host itself. */
export function nsEvent(hostId: string, raw: Record<string, unknown>): AppEvent | null {
  const type = raw.type as string | undefined;
  if (type === "resync" || type === "draft_updated") return null;
  if (type === "conversation_updated" && raw.conversation) {
    return {
      type: "conversation_updated",
      conversation: nsConversation(hostId, raw.conversation as Conversation),
    };
  }
  if ((type === "conversation_deleted" || type === "conversation_read") && typeof raw.id === "string") {
    return { ...(raw as object), id: remoteRef(hostId, raw.id) } as AppEvent;
  }
  if (typeof raw.conversationId !== "string") return null;
  const cid = remoteRef(hostId, raw.conversationId);
  if (type === "pi_event") {
    const inner = raw.event as { type?: string } | undefined;
    // Account quota of the *other* Mac's CLI login: not ours to show.
    if (inner?.type === "cli_rate_limit") return null;
    const seq = typeof raw.seq === "number" ? raw.seq : null;
    const seen = replayedSeq.get(cid);
    if (seq != null && seen != null && seq <= seen) return null;
  }
  return { ...(raw as object), conversationId: cid } as AppEvent;
}

// Events injected locally (live-turn replay after opening a running chat).
const localListeners = new Set<(e: AppEvent) => void>();

/** Subscribe to every remote host's pushes, already namespaced. */
export async function listenRemoteEvents(handler: (e: AppEvent) => void): Promise<() => void> {
  startRemoteHosts();
  localListeners.add(handler);
  const un = await listen<{ hostId: string; event: Record<string, unknown> }>(
    "remote-host-event",
    (e) => {
      const { hostId, event } = e.payload;
      if (event?.type === "resync") {
        fireResync(hostId);
        return;
      }
      const mapped = nsEvent(hostId, event);
      if (mapped) handler(mapped);
    },
  );
  return () => {
    localListeners.delete(handler);
    un();
  };
}

// --- Conversation API on a host --------------------------------------------

interface RemoteSnapshot {
  conversation: Conversation;
  messages: PiMessage[];
  liveEvents?: Record<string, unknown>[];
  liveSeq?: number;
}

async function loadLayout(hostId: string): Promise<RemoteLayout | null> {
  try {
    const sidebar = await rpc<{
      defaultWorkspace?: string;
      dirs?: string[];
      hidden?: string[];
      hiddenChats?: string[];
    }>(hostId, "workspaces.list");
    const hidden = new Set(sidebar.hidden ?? []);
    const layout: RemoteLayout = {
      defaultWorkspace: sidebar.defaultWorkspace
        ? remoteRef(hostId, sidebar.defaultWorkspace)
        : "",
      dirs: (sidebar.dirs ?? [])
        .filter((d) => !hidden.has(d))
        .map((d) => remoteRef(hostId, d)),
      hiddenChats: (sidebar.hiddenChats ?? []).map((id) => remoteRef(hostId, id)),
    };
    useRemoteHosts.setState((s) => ({ layouts: { ...s.layouts, [hostId]: layout } }));
    return layout;
  } catch {
    return useRemoteHosts.getState().layouts[hostId] ?? null;
  }
}

export const remoteApi = {
  /** Every paired host's chats (cached rows for hosts that are offline). */
  async listAll(includeArchived: boolean): Promise<Conversation[]> {
    startRemoteHosts();
    let hosts = useRemoteHosts.getState().hosts;
    if (hosts.length === 0 && isHost()) {
      hosts = await remoteHosts.list().catch(() => []);
      if (hosts.length) useRemoteHosts.setState({ hosts });
    }
    const lists = await Promise.all(
      hosts.map(async (h) => {
        try {
          const [rows, layout] = await Promise.all([
            rpc<Conversation[]>(h.id, "conversations.list", { archived: includeArchived }),
            loadLayout(h.id),
          ]);
          const hidden = new Set(layout?.hiddenChats ?? []);
          return rows
            .map((c) => nsConversation(h.id, c))
            .filter((c) => !hidden.has(c.id));
        } catch {
          return [];
        }
      }),
    );
    return lists.flat();
  },

  async create(dir: string, backend?: string): Promise<Conversation> {
    const { hostId, local } = need(dir);
    const row = await rpc<Conversation>(hostId, "conversations.create", {
      workspaceDir: local,
      ...(backend ? { backend } : {}),
    });
    return nsConversation(hostId, row);
  },

  async get(id: string): Promise<Conversation | null> {
    const { hostId, local } = need(id);
    const snap = await rpc<RemoteSnapshot>(hostId, "conversations.get", { id: local, limit: 1 });
    return snap?.conversation ? nsConversation(hostId, snap.conversation) : null;
  },

  /** Full history, then the open turn's events replayed on top (CLI runtimes
   *  write a turn to the transcript only once it ends). */
  async open(id: string): Promise<{ conversation: Conversation; messages: PiMessage[] }> {
    const { hostId, local } = need(id);
    const snap = await rpc<RemoteSnapshot>(hostId, "conversations.get", { id: local, limit: 0 });
    const live = snap.liveEvents ?? [];
    if (snap.liveSeq) replayedSeq.set(id, snap.liveSeq);
    if (live.length) {
      // After the caller has reset the chat from `messages`.
      setTimeout(() => {
        for (const event of live) {
          const e = { type: "pi_event", conversationId: id, event } as AppEvent;
          for (const fn of localListeners) fn(e);
        }
      }, 0);
    }
    return { conversation: nsConversation(hostId, snap.conversation), messages: snap.messages };
  },

  async update(id: string, patch: Record<string, unknown>): Promise<Conversation> {
    const { hostId, local } = need(id);
    const row = await rpc<Conversation>(hostId, "conversations.update", { id: local, ...patch });
    return nsConversation(hostId, row);
  },

  async send(
    id: string,
    message: string,
    images?: { type: "image"; data: string; mimeType: string }[],
  ): Promise<void> {
    const { hostId, local } = need(id);
    replayedSeq.delete(id);
    await rpc(hostId, "conversations.send", {
      id: local,
      message,
      images: images && images.length ? images : null,
    });
  },

  async call(id: string, method: string, extra?: Record<string, unknown>): Promise<unknown> {
    const { hostId, local } = need(id);
    return rpc(hostId, method, { id: local, ...extra });
  },

  async control(
    id: string,
    requestId: string | number,
    response: unknown,
    source?: string,
  ): Promise<void> {
    const { hostId, local } = need(id);
    await rpc(hostId, "conversations.control", {
      id: local,
      requestId,
      response,
      source: source ?? null,
    });
  },

  async retry(id: string): Promise<{ text: string; messages: PiMessage[] }> {
    const { hostId, local } = need(id);
    const { text } = await rpc<{ text: string }>(hostId, "conversations.retry", { id: local });
    const snap = await rpc<RemoteSnapshot>(hostId, "conversations.get", { id: local, limit: 0 });
    return { text, messages: snap.messages };
  },

  async summaries(
    ids: string[],
  ): Promise<Record<string, { firstPrompt: string | null; lastReply: string | null }>> {
    const byHost = new Map<string, string[]>();
    for (const id of ids) {
      const p = parseRemote(id);
      if (!p) continue;
      byHost.set(p.hostId, [...(byHost.get(p.hostId) ?? []), p.local]);
    }
    const out: Record<string, { firstPrompt: string | null; lastReply: string | null }> = {};
    await Promise.all(
      [...byHost].map(async ([hostId, locals]) => {
        try {
          const res = await rpc<Record<string, { firstPrompt: string | null; lastReply: string | null }>>(
            hostId,
            "conversations.summaries",
            { ids: locals },
          );
          for (const [k, v] of Object.entries(res ?? {})) out[remoteRef(hostId, k)] = v;
        } catch {}
      }),
    );
    return out;
  },

  /** Runtime / model options as the host sees them. */
  tuning(hostId: string, backend: string): Promise<unknown> {
    return rpc(hostId, "runtimes.tuning", { backend });
  },
};

/** A friendly error for actions that only exist for chats on this Mac. */
export function remoteUnsupported(): Promise<never> {
  return Promise.reject("This isn't available yet for chats on another Mac.");
}
