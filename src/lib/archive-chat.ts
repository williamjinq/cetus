import { toast } from "sonner";
import { useChatStore } from "@/lib/chat-store";
import { tt } from "@/lib/i18n";

/** Archiving stops everything a chat runs. Ask first if that would cut a reply
 *  short; idle chats, background tasks or not, are archived without a word. */
export function confirmArchive(ids: string[]): boolean {
  const { streamingIds } = useChatStore.getState();
  const working = ids.filter((id) => streamingIds.has(id)).length;
  if (working === 0) return true;
  return window.confirm(
    ids.length === 1
      ? tt("chat", "archive.confirmRunning")
      : tt("chat", "archive.confirmRunningMany", { count: working }),
  );
}

/** Say what archiving stopped, so a dev server never vanishes silently. */
export function reportStoppedJobs(count: number) {
  if (count === 0) return;
  toast(
    count === 1
      ? tt("chat", "archive.stoppedOne")
      : tt("chat", "archive.stoppedMany", { count }),
  );
}
