"use client";

// Chats on other Macs. This Mac pairs with another Mac's Cetus (Settings →
// Remote → Other Macs) and the Rust side (backend/src/remote_hosts.rs) keeps
// an encrypted session to each one. Here we fold those hosts' chats into the
// local lists: a remote chat's id and folder are namespaced as
// `rh:<hostId>:<id>` so every existing store, cache and sidebar keyed by
// conversation id or workspace dir keeps working unchanged, and api.ts routes
// calls on such ids to the host instead of the local backend.
//
// One Mac is shown at a time (`machine`): the lists, New chat and the folder
// pickers all follow it. It starts on this Mac, and a list refresh only waits
// for the picked Mac, so a slow one never holds up the local list. The others'
// chats are fetched in the background and kept in `rowsByHost`, so switching to
// one paints at once and its notifications know their chat's title.

import { useMemo } from "react";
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
  /** Folder icons picked on that Mac. */
  avatars?: Record<string, { color?: string; emoji?: string }>;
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

const MACHINE_KEY = "cetus.machine";

/** Kept across a window reload, not a relaunch: a fresh start is this Mac. */
function loadMachine(): string | null {
  try {
    return sessionStorage.getItem(MACHINE_KEY);
  } catch {
    return null;
  }
}

interface RemoteHostsState {
  hosts: RemoteHost[];
  layouts: Record<string, RemoteLayout>;
  /** The Mac being shown; null is this one. */
  machine: string | null;
}

export const useRemoteHosts = create<RemoteHostsState>(() => ({
  hosts: [],
  layouts: {},
  machine: loadMachine(),
}));

/** Another Mac's Chat folder until its layout has loaded. */
export function pendingDefaultDir(hostId: string): string {
  return remoteRef(hostId, "");
}

/** Whether a chat id or folder lives on `machine` (null: this Mac). */
export function onMachine(ref: string | null | undefined, machine: string | null): boolean {
  return (parseRemote(ref)?.hostId ?? null) === machine;
}

export function selectMachine(hostId: string | null) {
  if (useRemoteHosts.getState().machine === hostId) return;
  useRemoteHosts.setState({ machine: hostId });
  try {
    if (hostId) sessionStorage.setItem(MACHINE_KEY, hostId);
    else sessionStorage.removeItem(MACHINE_KEY);
  } catch {}
}

/** The Chat folder and folder list of the Mac being shown. */
export function machineFolders(
  { machine, layouts }: Pick<RemoteHostsState, "machine" | "layouts">,
  localDefault: string,
  localDirs: string[],
): { defaultWorkspace: string; dirs: string[] } {
  if (!machine) {
    return { defaultWorkspace: localDefault, dirs: localDirs.filter((d) => !isRemote(d)) };
  }
  const layout = layouts[machine];
  return {
    defaultWorkspace: layout?.defaultWorkspace || pendingDefaultDir(machine),
    dirs: layout?.dirs ?? [],
  };
}

export function useMachineFolders(localDefault: string, localDirs: string[]) {
  const machine = useRemoteHosts((s) => s.machine);
  const layouts = useRemoteHosts((s) => s.layouts);
  return useMemo(
    () => ({ machine, ...machineFolders({ machine, layouts }, localDefault, localDirs) }),
    [machine, layouts, localDefault, localDirs],
  );
}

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
    const { machine } = useRemoteHosts.getState();
    if (machine && !now.has(machine)) selectMachine(null);
    for (const id of rowsByHost.keys()) if (!now.has(id)) rowsByHost.delete(id);
    // An offline Mac answers from the last list the backend saved.
    for (const h of hosts) if (!rowsByHost.has(h.id) && !warming.has(h.id)) warmRows(h.id);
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

/** Points the files a host's messages hand over at that host: a path in them
 *  is one on the other Mac, and `rh:<host>:<path>` is what the backend and the
 *  `asset:` protocol know to fetch. Untouched values come back as they were. */
export function nsFiles<T>(hostId: string, value: T): T {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    let changed = false;
    const next = value.map((v) => {
      const n = nsFiles(hostId, v);
      if (n !== v) changed = true;
      return n;
    });
    return changed ? (next as T) : value;
  }
  const src = value as Record<string, unknown>;
  if (src.kind === "artifact" && typeof src.path === "string") {
    const ref = (p: unknown) => (typeof p === "string" && p && !isRemote(p) ? remoteRef(hostId, p) : p);
    return { ...src, path: ref(src.path), snapshotPath: ref(src.snapshotPath) } as T;
  }
  let out: Record<string, unknown> | null = null;
  for (const [k, v] of Object.entries(src)) {
    const n = nsFiles(hostId, v);
    if (n !== v) (out ??= { ...src })[k] = n;
  }
  return (out ?? value) as T;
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
    return { ...(raw as object), conversationId: cid, event: nsFiles(hostId, inner) } as AppEvent;
  }
  return { ...(raw as object), conversationId: cid } as AppEvent;
}

// --- Chat lists kept per host -----------------------------------------------

/** Every host's chats (namespaced, hidden ones included) as last fetched, kept
 *  current by the events it pushes. */
const rowsByHost = new Map<string, Conversation[]>();
const rowsSeq = new Map<string, number>();
const warming = new Set<string>();

async function fetchRows(hostId: string): Promise<Conversation[]> {
  const seq = (rowsSeq.get(hostId) ?? 0) + 1;
  rowsSeq.set(hostId, seq);
  const rows = (
    await rpc<Conversation[]>(hostId, "conversations.list", { archived: false })
  ).map((c) => nsConversation(hostId, c));
  // A slower, older answer never replaces a newer one.
  if (rowsSeq.get(hostId) === seq) rowsByHost.set(hostId, rows);
  return rows;
}

function warmRows(hostId: string) {
  warming.add(hostId);
  Promise.all([fetchRows(hostId), loadLayout(hostId)])
    .catch(() => {})
    .finally(() => warming.delete(hostId));
}

function withoutHidden(hostId: string, rows: Conversation[]): Conversation[] {
  const hidden = new Set(useRemoteHosts.getState().layouts[hostId]?.hiddenChats ?? []);
  return hidden.size ? rows.filter((c) => !hidden.has(c.id)) : rows;
}

/** A host's chats as last known, without asking it. */
export function cachedRemoteRows(hostId: string): Conversation[] {
  return withoutHidden(hostId, rowsByHost.get(hostId) ?? []);
}

/** Folds a host's change to one chat into its kept list. */
export function noteRemoteEvent(e: AppEvent) {
  if (e.type !== "conversation_updated" && e.type !== "conversation_deleted") return;
  const id = e.type === "conversation_updated" ? e.conversation.id : e.id;
  const hostId = parseRemote(id)?.hostId;
  if (!hostId) return;
  // No list yet: one row must not pass for the whole of it.
  const rows = rowsByHost.get(hostId);
  if (!rows) return;
  const row = e.type === "conversation_updated" && e.conversation.archivedAt == null ? e.conversation : null;
  const known = rows.some((c) => c.id === id);
  rowsByHost.set(
    hostId,
    !row
      ? rows.filter((c) => c.id !== id)
      : known
        ? rows.map((c) => (c.id === id ? row : c))
        : [row, ...rows],
  );
}

/** How long a notification waits for a title it has to ask for. */
const TITLE_WAIT = 4000;

/** A remote chat's title: the kept one, else asked from its Mac. */
export async function remoteTitle(id: string): Promise<string | null> {
  const hostId = parseRemote(id)?.hostId;
  if (!hostId) return null;
  const kept = rowsByHost.get(hostId)?.find((c) => c.id === id)?.title?.trim();
  if (kept) return kept;
  const asked = remoteApi.get(id).then(
    (c) => c?.title?.trim() || null,
    () => null,
  );
  return Promise.race([
    asked,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), TITLE_WAIT)),
  ]);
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
        // The shown Mac's list is refetched by the listeners.
        if (hostId !== useRemoteHosts.getState().machine) warmRows(hostId);
        fireResync(hostId);
        return;
      }
      const mapped = nsEvent(hostId, event);
      if (!mapped) return;
      noteRemoteEvent(mapped);
      handler(mapped);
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
  totalMessages?: number;
}

async function loadLayout(hostId: string): Promise<RemoteLayout | null> {
  try {
    const sidebar = await rpc<{
      defaultWorkspace?: string;
      dirs?: string[];
      hidden?: string[];
      hiddenChats?: string[];
      avatars?: RemoteLayout["avatars"];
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
      avatars: Object.fromEntries(
        Object.entries(sidebar.avatars ?? {}).map(([d, a]) => [remoteRef(hostId, d), a]),
      ),
    };
    useRemoteHosts.setState((s) => ({ layouts: { ...s.layouts, [hostId]: layout } }));
    return layout;
  } catch {
    return useRemoteHosts.getState().layouts[hostId] ?? null;
  }
}

export const remoteApi = {
  /** The shown Mac's chats, when it isn't this one (its cached rows while it
   *  is offline). */
  async listShown(includeArchived: boolean): Promise<Conversation[]> {
    startRemoteHosts();
    const { machine } = useRemoteHosts.getState();
    if (!machine) return [];
    let hosts = useRemoteHosts.getState().hosts;
    if (hosts.length === 0 && isHost()) {
      hosts = await remoteHosts.list().catch(() => []);
      if (hosts.length) useRemoteHosts.setState({ hosts });
    }
    const lists = await Promise.all(
      hosts.filter((h) => h.id === machine).map(async (h) => {
        try {
          const [rows] = await Promise.all([
            includeArchived
              ? rpc<Conversation[]>(h.id, "conversations.list", { archived: true }).then((all) =>
                  all.map((c) => nsConversation(h.id, c)),
                )
              : fetchRows(h.id),
            loadLayout(h.id),
          ]);
          return withoutHidden(h.id, rows);
        } catch {
          return includeArchived ? [] : cachedRemoteRows(h.id);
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

  /** The history, then the open turn's events replayed on top (CLI runtimes
   *  write a turn to the transcript only once it ends). `limit` asks for just
   *  the latest messages: a whole transcript can be megabytes over the relay. */
  async open(
    id: string,
    limit = 0,
  ): Promise<{ conversation: Conversation; messages: PiMessage[]; partial: boolean }> {
    const { hostId, local } = need(id);
    const snap = await rpc<RemoteSnapshot>(hostId, "conversations.get", { id: local, limit });
    const live = nsFiles(hostId, snap.liveEvents ?? []);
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
    return {
      conversation: nsConversation(hostId, snap.conversation),
      messages: nsFiles(hostId, snap.messages),
      partial: (snap.totalMessages ?? 0) > snap.messages.length,
    };
  },

  /** The whole history of a chat at rest; null while a turn is open, whose
   *  events are already streaming in. */
  async history(id: string): Promise<PiMessage[] | null> {
    const { hostId, local } = need(id);
    const snap = await rpc<RemoteSnapshot>(hostId, "conversations.get", { id: local, limit: 0 });
    return snap.liveEvents?.length ? null : nsFiles(hostId, snap.messages);
  },

  async update(id: string, patch: Record<string, unknown>): Promise<Conversation> {
    const { hostId, local } = need(id);
    const row = nsConversation(
      hostId,
      await rpc<Conversation>(hostId, "conversations.update", { id: local, ...patch }),
    );
    noteRemoteEvent({ type: "conversation_updated", conversation: row });
    return row;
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
    return { text, messages: nsFiles(hostId, snap.messages) };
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

  /** The repo icon the host shows for a folder, as an image src. */
  async repoIcon(dir: string): Promise<string | null> {
    const { hostId, local } = need(dir);
    if (!local) return null;
    const icon = await rpc<{ url?: string | null; data?: string | null } | null>(
      hostId,
      "workspaces.icon",
      { dir: local },
    );
    // `data` is always a small PNG or a GitHub avatar; the type is sniffed.
    return icon?.data ? `data:image/png;base64,${icon.data}` : (icon?.url ?? null);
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
