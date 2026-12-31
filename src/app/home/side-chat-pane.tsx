"use client";

import { useEffect, useState } from "react";
import { ChevronDown, MessageSquareShare } from "lucide-react";
import { toast } from "sonner";
import { ChatPane } from "@/components/chat/chat-pane";
import type {
  ComposerAttachment,
  ComposerRuntimeSelection,
} from "@/components/chat/composer";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { useChatStore, useHasMessages, useIsStreaming } from "@/lib/chat-store";
import { useTranslation } from "@/lib/i18n";
import { useSideChats } from "@/lib/side-chats";
import type { Conversation, PiMessage } from "@/lib/types";
import { isNothingToRetry, lastUserText } from "./home-utils";
import { sendToSideChat, startSideChat } from "./side-chat-actions";

/** A side chat in the workspace panel. `sideId` is null until the first
 *  message, so opening and closing one leaves nothing behind. */
export function SideChatPane({
  parent,
  sideId,
  draftKey,
  workspaceDir,
  defaultWorkspace,
  onOpen,
  onPromoted,
}: {
  parent: Conversation;
  sideId: string | null;
  /** Keeps what is typed before the side chat exists. */
  draftKey: string;
  workspaceDir: string | null;
  defaultWorkspace: string;
  /** Show another side chat of the same parent in this tab. */
  onOpen: (id: string) => void;
  /** It became a chat of its own. */
  onPromoted: (conversation: Conversation, messages: PiMessage[]) => void;
}) {
  const { t } = useTranslation("chat");
  const row = useSideChats((s) => (sideId ? s.rows[sideId] : undefined));
  const hasMessages = useHasMessages(sideId);
  const streaming = useIsStreaming(sideId);
  const [past, setPast] = useState<Conversation[]>([]);
  const [focusToken, setFocusToken] = useState(1);
  const [retrying, setRetrying] = useState(false);
  const [starting, setStarting] = useState(false);
  const [runtime, setRuntime] = useState<ComposerRuntimeSelection>({
    backend: parent.backend,
    cliModel: parent.cliModel ?? "",
    cliEffort: parent.cliEffort ?? "",
  });

  useEffect(() => {
    let alive = true;
    api
      .listSideChats(parent.id)
      .then((rows) => {
        if (!alive) return;
        useSideChats.getState().put(rows);
        setPast(rows);
      })
      .catch(console.error);
    return () => {
      alive = false;
    };
  }, [parent.id, sideId]);

  // One opened before a restart has its transcript on disk only.
  useEffect(() => {
    if (!sideId || useChatStore.getState().chats[sideId]) return;
    let alive = true;
    api
      .switchConversation(sideId)
      .then(({ messages }) => {
        if (alive && !useChatStore.getState().chats[sideId])
          useChatStore.getState().reset(sideId, messages);
      })
      .catch(console.error);
    return () => {
      alive = false;
    };
  }, [sideId]);

  async function send(
    text: string,
    attachments: ComposerAttachment[] = [],
    picked?: ComposerRuntimeSelection,
  ) {
    let id = sideId;
    if (!id) {
      if (starting) return;
      setStarting(true);
      try {
        id = (await startSideChat(parent.id)).id;
      } catch (e) {
        toast.error(String(e));
        return;
      } finally {
        setStarting(false);
      }
      onOpen(id);
    }
    setFocusToken((n) => n + 1);
    await sendToSideChat(id, text, attachments, picked);
  }

  async function retry() {
    if (!sideId || retrying) return;
    setRetrying(true);
    const store = useChatStore.getState();
    try {
      let text = lastUserText(sideId);
      try {
        const rolled = await api.retryLastTurn(sideId);
        text = rolled.text;
        store.reset(sideId, rolled.messages);
      } catch (e) {
        // The message never reached the session: send the one on screen again.
        if (!isNothingToRetry(e) || !text) throw e;
        store.reset(sideId, []);
      }
      store.setError(sideId, null);
      await sendToSideChat(sideId, text);
    } catch (e) {
      store.setError(sideId, String(e));
    } finally {
      setRetrying(false);
    }
  }

  async function promote() {
    if (!sideId) return;
    try {
      const { conversation, messages } = await api.promoteSideChat(sideId);
      useSideChats.getState().drop(sideId);
      onPromoted(conversation, messages);
    } catch (e) {
      toast.error(String(e));
    }
  }

  const others = past.filter((c) => c.id !== sideId);
  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-testid="side-chat"
      data-side-chat-id={sideId ?? undefined}
    >
      {(others.length > 0 || hasMessages) && (
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border/70 px-2">
          {others.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  className="text-muted-foreground"
                >
                  {t("sideChat.earlier")}
                  <ChevronDown className="size-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                {others.map((c) => (
                  <DropdownMenuItem key={c.id} onSelect={() => onOpen(c.id)}>
                    <span className="truncate">
                      {c.title || t("sideChat.title")}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <span />
          )}
          {hasMessages && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="text-muted-foreground"
              disabled={streaming}
              title={t("sideChat.promoteHint")}
              data-testid="side-chat-promote"
              onClick={() => void promote()}
            >
              <MessageSquareShare className="size-3.5" />
              {t("sideChat.promote")}
            </Button>
          )}
        </div>
      )}
      <ChatPane
        convId={sideId}
        backend={row?.backend ?? runtime.backend}
        draftKey={sideId ? `chat:${sideId}` : draftKey}
        workspaceDir={workspaceDir}
        defaultWorkspace={defaultWorkspace}
        emptyHeadline={t("sideChat.headline")}
        emptyPlaceholder={t("sideChat.placeholder")}
        focusToken={focusToken}
        onSend={(text, attachments, picked) =>
          void send(text, attachments, picked)
        }
        onAbort={() => {
          if (!sideId) return;
          useChatStore.getState().endStream(sideId);
          void api.abort(sideId);
        }}
        onRetry={() => void retry()}
        retrying={retrying}
        onAddToMain={(text) =>
          useSideChats.getState().quoteInto(parent.id, text)
        }
        pendingBackend={runtime.backend}
        onPendingBackendChange={(backend) =>
          setRuntime((r) => ({ ...r, backend }))
        }
        pendingCliModel={runtime.cliModel}
        pendingCliEffort={runtime.cliEffort}
        onPendingTuningChange={(cliModel, cliEffort) =>
          setRuntime((r) => ({ ...r, cliModel, cliEffort }))
        }
      />
    </div>
  );
}
