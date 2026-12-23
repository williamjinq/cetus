// Live asks from owner runs: a question or permission prompt that blocks the
// run right now. They are separate from inbox items (`cetus owner ask`), which
// the owner files and moves on from, but both mean "waiting on you".

import { useMemo } from "react";
import { useInputIds } from "./session-activity";
import type { Conversation } from "./types";

const NONE: Conversation[] = [];

/** Runs blocked on the user, keyed by owner id. */
export function useOwnerAsks(
  conversations: Conversation[],
): (ownerId: string) => Conversation[] {
  const inputIds = useInputIds();
  return useMemo(() => {
    const by = new Map<string, Conversation[]>();
    for (const c of conversations) {
      if (!c.ownerId || !inputIds.has(c.id)) continue;
      const list = by.get(c.ownerId);
      if (list) list.push(c);
      else by.set(c.ownerId, [c]);
    }
    return (id) => by.get(id) ?? NONE;
  }, [conversations, inputIds]);
}
