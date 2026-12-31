import { create } from "zustand";
import type { QuoteRequest } from "@/components/chat/composer";
import type { Conversation } from "@/lib/types";

/** Side chats: questions asked beside a chat while its agent keeps working.
 *  They are never in the conversation list, so their rows live here, along
 *  with quotes on their way from a side chat to the chat it belongs to. */
interface SideChatState {
  rows: Record<string, Conversation>;
  /** Quote waiting for a chat's composer, by conversation id. */
  quotes: Record<string, QuoteRequest>;
  put: (rows: Conversation[]) => void;
  drop: (id: string) => void;
  quoteInto: (convId: string, text: string) => void;
  clearQuote: (convId: string) => void;
}

let quoteId = 0;

export const useSideChats = create<SideChatState>()((set) => ({
  rows: {},
  quotes: {},
  put: (rows) =>
    set((s) => ({
      rows: { ...s.rows, ...Object.fromEntries(rows.map((r) => [r.id, r])) },
    })),
  drop: (id) =>
    set((s) => {
      const { [id]: _gone, ...rows } = s.rows;
      return { rows };
    }),
  quoteInto: (convId, text) =>
    set((s) => ({
      quotes: { ...s.quotes, [convId]: { id: ++quoteId, text } },
    })),
  clearQuote: (convId) =>
    set((s) => {
      const { [convId]: _applied, ...quotes } = s.quotes;
      return { quotes };
    }),
}));
