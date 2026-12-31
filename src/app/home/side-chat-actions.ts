import type {
  ComposerAttachment,
  ComposerRuntimeSelection,
} from "@/components/chat/composer";
import { api } from "@/lib/api";
import { useChatStore } from "@/lib/chat-store";
import { useSideChats } from "@/lib/side-chats";
import type { Conversation } from "@/lib/types";
import { prepareOutgoing } from "./home-utils";

export async function startSideChat(parentId: string): Promise<Conversation> {
  const row = await api.startSideChat(parentId);
  useSideChats.getState().put([row]);
  return row;
}

/** Send a message in a side chat. Mid-reply it steers, as the runtimes do. */
export async function sendToSideChat(
  id: string,
  text: string,
  attachments: ComposerAttachment[] = [],
  runtime?: ComposerRuntimeSelection,
): Promise<void> {
  const chat = useChatStore.getState();
  chat.ensure(id);
  try {
    const row = useSideChats.getState().rows[id];
    if (runtime && row) {
      const switched = runtime.backend !== row.backend;
      if (switched) {
        await api.setConversationBackend(id, runtime.backend);
        chat.setCliCommands(id, []);
        chat.clearCliContextUsage(id);
      }
      if (
        switched ||
        runtime.cliModel !== (row.cliModel ?? "") ||
        runtime.cliEffort !== (row.cliEffort ?? "")
      ) {
        await api.setConversationCliModel(
          id,
          runtime.cliModel,
          runtime.cliEffort,
        );
      }
      useSideChats.getState().put([{ ...row, ...runtime }]);
    }
    const backend = runtime?.backend ?? row?.backend;
    if (
      backend === "codex" &&
      attachments.length === 0 &&
      /^\/compact(?:\s.*)?$/s.test(text.trim())
    ) {
      await api.compactConversation(id);
      return;
    }
    const out = await prepareOutgoing(id, text, attachments);
    chat.userSent(id, text, out.localImages, out.savedFiles);
    await api.sendPrompt(id, out.piMessage, out.piImages);
    // The first message names it.
    const named = await api.getConversation(id);
    if (named?.sideOf) useSideChats.getState().put([named]);
  } catch (e) {
    useChatStore.getState().setError(id, String(e));
  }
}
