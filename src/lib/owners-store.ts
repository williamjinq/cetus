"use client";
// Live Owners state shared by the sidebar (badge) and the Owners page. Loaded
// once, then kept current by owner_* app events, so a change made anywhere —
// the page, `cetus owner …` from an agent, a scheduled run — shows up at once.

import { useEffect } from "react";
import { create } from "zustand";
import { api, onAppEvent } from "@/lib/api";
import type { Owner, OwnerInboxItem } from "@/lib/types";

interface OwnersState {
  owners: Owner[];
  /** Every owner's inbox: open items plus recently resolved ones. */
  inbox: OwnerInboxItem[];
  loaded: boolean;
  selectedId: string | null;
  select: (id: string | null) => void;
  upsertOwner: (o: Owner) => void;
  removeOwner: (id: string) => void;
  upsertInbox: (item: OwnerInboxItem) => void;
  refresh: () => Promise<void>;
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
}

export const useOwnersStore = create<OwnersState>((set) => ({
  owners: [],
  inbox: [],
  loaded: false,
  selectedId: null,
  select: (id) => set({ selectedId: id }),
  upsertOwner: (o) => set((s) => ({ owners: upsert(s.owners, o) })),
  removeOwner: (id) =>
    set((s) => ({
      owners: s.owners.filter((o) => o.id !== id),
      inbox: s.inbox.filter((i) => i.ownerId !== id),
      selectedId: s.selectedId === id ? null : s.selectedId,
    })),
  upsertInbox: (item) =>
    set((s) => ({
      inbox: upsert(s.inbox, item).sort(
        (a, b) =>
          Number(b.status === "open") - Number(a.status === "open") ||
          (b.resolvedAt ?? b.createdAt) - (a.resolvedAt ?? a.createdAt),
      ),
    })),
  refresh: async () => {
    const [owners, inbox] = await Promise.all([
      api.listOwners(),
      api.listOwnerInbox(null),
    ]);
    set({ owners, inbox, loaded: true });
  },
}));

let subscribed = false;

/** Load owners and subscribe to their events. Safe to call from many
 *  components; the work happens once per window. */
export function useOwnersBootstrap() {
  useEffect(() => {
    if (subscribed) return;
    subscribed = true;
    const store = useOwnersStore.getState();
    store.refresh().catch(() => {
      // Older backend or a transient failure: leave the list empty.
    });
    onAppEvent((evt) => {
      const s = useOwnersStore.getState();
      switch (evt.type) {
        case "owner_updated":
          s.upsertOwner(evt.owner);
          break;
        case "owner_deleted":
          s.removeOwner(evt.id);
          break;
        case "owner_inbox_added":
        case "owner_inbox_updated":
          s.upsertInbox(evt.item);
          break;
      }
    }).catch(() => {
      subscribed = false;
    });
  }, []);
}

/** Open inbox items across every owner, for the sidebar badge. */
export function useOpenOwnerInboxCount(): number {
  return useOwnersStore(
    (s) => s.inbox.filter((i) => i.status === "open").length,
  );
}
