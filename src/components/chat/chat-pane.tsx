"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArtifactNavProvider } from "@/components/chat/artifact-view";
import type { RuntimeSwitchTarget } from "@/components/chat/backend-picker";
import { MessageListBoundary } from "@/components/chat/message-list-boundary";
import { CliControlCard } from "@/components/chat/cli-control-card";
import { WallpaperFrame } from "@/components/chat/wallpaper-frame";
import { GlyphBackdrop } from "@/components/chat/glyph-backdrop";
import { Spinner } from "@/components/ui/spinner";
import {
  Composer,
  type ComposerAttachment,
  type ComposerDraftRequest,
  type ComposerRuntimeSelection,
  type QuoteRequest,
  type QueuedMessage,
  type SideChatRequest,
} from "@/components/chat/composer";
import {
  useCompaction,
  useHasMessages,
  useIsStreaming,
} from "@/lib/chat-store";
import { useTranslation } from "@/lib/i18n";
import { useSideChats } from "@/lib/side-chats";
import { flavorHeadline } from "@/lib/chat-flavor";
import { DEFAULT_BACKEND } from "@/lib/runtime-settings";
import type { BackendId } from "@/lib/types";
import { MessageList } from "./message-list";
import {
  BackgroundTasksBar,
  useBackgroundItems,
} from "./background-tasks-bar";
import { useSessionTimeline } from "@/components/threads/session-timeline";
import { QueuedMessages } from "./chat-status";

interface Props {
  /** Conversation id to subscribe to. Null means "new chat" — shows hero. */
  convId: string | null;
  /** Runtime currently serving this conversation. Drives status semantics and
   *  color only; the normalized turn/task events remain runtime-agnostic. */
  backend?: BackendId;
  workspaceDir: string | null;
  defaultWorkspace: string;
  /** Omit where the folder is fixed: the picker is left out. */
  onWorkspaceChange?: (dir: string) => void;
  onSend: (
    text: string,
    attachments: ComposerAttachment[],
    runtime?: ComposerRuntimeSelection,
  ) => void;
  /** Route a leading-`!` command from the Composer to the Terminal surface. */
  onBash?: (command: string) => void;
  onAbort: () => void;
  /** Roll back + rerun the last failed turn — drives the inline error row's Retry button. */
  onRetry?: () => void;
  /** Copy the current conversation through a specific message into a new chat. */
  onForkMessage?: (messageKey: string, messageIndex: number) => void;
  /** Ask in a side chat instead: a `/btw` or `/side` message, or an empty text
   *  to just open one. Omit where there is none to open. */
  onSideChat?: SideChatRequest;
  /** Ask about a selection in a side chat. */
  onAskAside?: (text: string) => void;
  /** This is a side chat: quote into its main chat's composer. */
  onAddToMain?: (text: string) => void;
  /** Whether a retry is currently in flight (disables/animates the button). */
  retrying?: boolean;
  /** Follow-up queue (messages typed while the agent is mid-run). When omitted,
   *  the composer falls back to immediate steer while streaming. */
  queued?: QueuedMessage[];
  onQueue?: (
    text: string,
    attachments: ComposerAttachment[],
    runtime?: ComposerRuntimeSelection,
    beforeIds?: string[],
  ) => void;
  onSteerQueued?: (id: string) => void;
  onRemoveQueued?: (id: string) => void;
  focusToken: number;
  /** Persist the composer's unsent draft under this key (forwarded to Composer).
   *  Omit to keep the draft ephemeral (e.g. the detail dialog). */
  draftKey?: string;
  /** Headline shown above the composer when no messages exist yet. */
  emptyHeadline?: string;
  /** Composer hint to go with it. */
  emptyPlaceholder?: string;
  /** Visually pause the composer (e.g. detail dialog before history loads). */
  disabled?: boolean;
  /** Backend choice for the not-yet-created conversation (hero composer);
   *  forwarded to the Composer. See Composer's prop docs. */
  pendingBackend?: BackendId;
  onPendingBackendChange?: (backend: BackendId) => void;
  pendingCliModel?: string;
  pendingCliEffort?: string;
  onPendingTuningChange?: (model: string, effort: string) => void;
  /** Keyboard runtime-switch request (token-keyed), forwarded to the Composer. */
  backendSwitch?: ({ token: number } & RuntimeSwitchTarget) | null;
  /** Tab-to-cycle-runtime request, forwarded to the Composer. */
  onRequestBackendSwitch?: (target: RuntimeSwitchTarget) => void;
  /** Nudge the reading column toward the sidebar on wide desktop layouts.
   *  The main shell enables this only while the right workspace dock is closed;
   *  embedded/detail chat surfaces keep true geometric centering. */
  opticalCenter?: boolean;
  /** The last turn was cut down mid-run (app quit / update restart / crash) —
   *  show the resume banner above the composer. Hidden while streaming. */
  interrupted?: boolean;
  /** Resume the interrupted turn (sends a continuation prompt). */
  onResumeInterrupted?: () => void;
  /** Dismiss the interrupted-run banner without resuming. */
  onDismissInterrupted?: () => void;
}

/** The shared "chat experience" body — messages list + composer with
 *  workspace/model pickers. Used by the main chat view, the new-task dialog,
 *  and the session detail dialog so each one feels identical to compose in.
 *  Sticks to the bottom while streaming, releases stick when the user scrolls
 *  up (so reading older context doesn't fight live updates). */
export function ChatPane({
  convId,
  backend = DEFAULT_BACKEND,
  workspaceDir,
  defaultWorkspace,
  onWorkspaceChange,
  onSend,
  onBash,
  onAbort,
  onRetry,
  onForkMessage,
  onSideChat,
  onAskAside,
  onAddToMain,
  retrying,
  queued,
  onQueue,
  onSteerQueued,
  onRemoveQueued,
  focusToken,
  draftKey,
  emptyHeadline,
  emptyPlaceholder,
  disabled,
  pendingBackend,
  onPendingBackendChange,
  pendingCliModel,
  pendingCliEffort,
  onPendingTuningChange,
  backendSwitch,
  onRequestBackendSwitch,
  opticalCenter = false,
  interrupted,
  onResumeInterrupted,
  onDismissInterrupted,
}: Props) {
  const { t, locale } = useTranslation("chat");
  const hasMessages = useHasMessages(convId);
  const timeline = useSessionTimeline();
  const isStreaming = useIsStreaming(convId);
  // While a run is live, say how much of it is background work — "Agent is
  // running…" alone reads as one busy model when eight tasks are in flight.
  const backgroundCount = useBackgroundItems(convId ?? "").length;
  const runningPlaceholder =
    isStreaming && backgroundCount > 0
      ? t(
          onQueue
            ? "composer.placeholderQueueBackground"
            : "composer.placeholderRunningBackground",
          { count: backgroundCount },
        )
      : undefined;
  const compaction = useCompaction(convId);
  const [quoteRequest, setQuoteRequest] = useState<QuoteRequest | null>(null);
  const [queuedDrafts, setQueuedDrafts] = useState<
    Record<string, { request: ComposerDraftRequest | null; beforeIds: string[] }>
  >({});
  const queuedDraftKey = convId ?? "new";
  const queuedDraft = queuedDrafts[queuedDraftKey] ?? null;
  const quoteIdRef = useRef(0);
  const queuedDraftIdRef = useRef(0);
  // A fresh greeting per new chat. Keyed on focusToken (bumped when "New chat"
  // is clicked) + convId + locale so it re-rolls on a new chat but stays put
  // across keystrokes/re-renders. An explicit emptyHeadline prop still wins.
  const randomHeadline = useMemo(
    () => flavorHeadline(locale),
    [locale, convId, focusToken],
  );
  const headline = emptyHeadline ?? randomHeadline;
  const addQuote = useCallback((text: string) => {
    quoteIdRef.current += 1;
    setQuoteRequest({ id: quoteIdRef.current, text });
  }, []);
  // An answer sent over from one of this chat's side chats.
  const sentQuote = useSideChats((s) =>
    convId ? s.quotes[convId] : undefined,
  );
  useEffect(() => {
    if (!convId || !sentQuote) return;
    addQuote(sentQuote.text);
    useSideChats.getState().clearQuote(convId);
  }, [addQuote, convId, sentQuote]);
  // Requests are one-shot. The composer remounts on every chat switch, so one
  // left here would be applied again: a dismissed quote would come back (in any
  // chat), and a queued message being edited would lose its edits.
  const clearQuoteRequest = useCallback((id: number) => {
    setQuoteRequest((request) => (request?.id === id ? null : request));
  }, []);
  const clearDraftRequest = useCallback(
    (id: number) => {
      setQueuedDrafts((drafts) => {
        const draft = drafts[queuedDraftKey];
        if (draft?.request?.id !== id) return drafts;
        // Keep the entry: beforeIds still places the edited message on submit.
        return { ...drafts, [queuedDraftKey]: { ...draft, request: null } };
      });
    },
    [queuedDraftKey],
  );
  const editQueued = useCallback(
    (id: string) => {
      const index = (queued ?? []).findIndex((item) => item.id === id);
      if (index < 0) return;
      const item = queued![index];
      queuedDraftIdRef.current += 1;
      setQueuedDrafts((drafts) => ({
        ...drafts,
        [queuedDraftKey]: {
          request: {
            id: queuedDraftIdRef.current,
            text: item.text,
            attachments: item.attachments,
          },
          // Reinsert before the first successor that still exists when the
          // edited draft is submitted. This preserves FIFO order even if
          // earlier queued turns finish while the user is editing.
          beforeIds: queued!.slice(index + 1).map((successor) => successor.id),
        },
      }));
      onRemoveQueued?.(id);
    },
    [onRemoveQueued, queued, queuedDraftKey],
  );
  const queueFromComposer = useCallback(
    (
      text: string,
      attachments: ComposerAttachment[],
      runtime?: ComposerRuntimeSelection,
    ) => {
      onQueue?.(text, attachments, runtime, queuedDraft?.beforeIds);
      setQueuedDrafts((drafts) => {
        const { [queuedDraftKey]: _submitted, ...rest } = drafts;
        return rest;
      });
    },
    [onQueue, queuedDraft, queuedDraftKey],
  );
  const sendFromComposer = useCallback(
    (
      text: string,
      attachments: ComposerAttachment[],
      runtime?: ComposerRuntimeSelection,
    ) => {
      onSend(text, attachments, runtime);
      setQueuedDrafts((drafts) => {
        const { [queuedDraftKey]: _submitted, ...rest } = drafts;
        return rest;
      });
    },
    [onSend, queuedDraftKey],
  );

  // In the Threads view Cetus's pane is also the folder's timeline, so it
  // shows the list as soon as the folder has sessions, before Cetus speaks.
  const showList = hasMessages || !!timeline?.sessions.length;

  // The docked composer floats over the bottom of the message list. Publish
  // its measured height as `--chat-dock-h` on the frame so the list can
  // reserve matching end space (and the jump button / turn rail can clear
  // it). Written straight to the DOM: a growing draft must never re-render
  // the message list. The list's own initial end-seek runs before this
  // (child layout effects first); the CSS default keeps that frame close.
  const dockRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dock = dockRef.current;
    const frame = dock?.parentElement;
    if (!dock || !frame) return;
    let last = -1;
    const publish = () => {
      const height = Math.ceil(dock.getBoundingClientRect().height);
      if (height <= 0 || height === last) return;
      last = height;
      frame.style.setProperty("--chat-dock-h", `${height}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(dock);
    return () => {
      observer.disconnect();
      frame.style.removeProperty("--chat-dock-h");
    };
  }, [showList]);

  if (!showList) {
    return (
      <WallpaperFrame className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-6">
        {/* Remounts per new chat, so the light rises again. */}
        <GlyphBackdrop
          key={focusToken}
          className={opticalCenter ? "xl:-translate-x-10 2xl:-translate-x-12" : ""}
        />
        <div
          className={`relative z-10 w-full max-w-2xl space-y-4 panel-motion transition-[translate] ${
            opticalCenter ? "xl:-translate-x-10 2xl:-translate-x-12" : ""
          }`}
        >
          <h2 className="text-center font-serif text-3xl italic tracking-tight text-foreground">
            {headline}
          </h2>
          <Composer
            variant="hero"
            placeholder={emptyPlaceholder}
            focusToken={focusToken}
            draftKey={draftKey}
            disabled={disabled}
            streaming={isStreaming}
            conversationId={convId}
            workspaceDir={workspaceDir}
            defaultWorkspace={defaultWorkspace}
            onWorkspaceChange={onWorkspaceChange}
            onSend={onSend}
            onBash={onBash}
            onAbort={onAbort}
            quoteRequest={quoteRequest}
            onQuoteRequestApplied={clearQuoteRequest}
            pendingBackend={pendingBackend}
            onPendingBackendChange={onPendingBackendChange}
            pendingCliModel={pendingCliModel}
            pendingCliEffort={pendingCliEffort}
            onPendingTuningChange={onPendingTuningChange}
            backendSwitch={backendSwitch}
            onRequestBackendSwitch={onRequestBackendSwitch}
          />
        </div>
      </WallpaperFrame>
    );
  }

  return (
    <WallpaperFrame className="relative flex min-h-0 flex-1 flex-col bg-background">
      <ArtifactNavProvider convId={convId}>
        <MessageListBoundary key={convId ?? "new"}>
          <MessageList
            convId={convId}
            workspaceDir={workspaceDir}
            isStreaming={isStreaming}
            onRetry={onRetry}
            onForkMessage={onForkMessage}
            retrying={retrying}
            onQuote={addQuote}
            onAskAside={onAskAside}
            onAddToMain={onAddToMain}
            opticalCenter={opticalCenter}
          />
        </MessageListBoundary>
      </ArtifactNavProvider>
      {/* Overlaid, not stacked: the list runs underneath and shows through the
          frosted composer. The dock itself ignores the pointer so wheel and
          trackpad scrolling over its empty gutters still reach the list; only
          the content column takes input. */}
      <div
        ref={dockRef}
        data-chat-composer-dock
        className="chat-composer-dock pointer-events-none absolute inset-x-0 bottom-0 z-20 chat-column-gutter pb-3 pt-3"
      >
        <div
          className={`pointer-events-auto relative mx-auto max-w-4xl panel-motion transition-[translate] ${
            opticalCenter ? "xl:-translate-x-10 2xl:-translate-x-12" : ""
          }`}
        >
          {/* One shelf standing on the composer's top edge; whatever is live
              becomes a row in it. Hidden while every row renders nothing. */}
          <div className={DOCK_SHELF}>
            {convId ? <BackgroundTasksBar convId={convId} /> : null}
            {interrupted && !isStreaming ? (
              <InterruptedBar
                onResume={onResumeInterrupted}
                onDismiss={onDismissInterrupted}
              />
            ) : null}
            {compaction.active ? (
              <CompactionBar reason={compaction.reason} />
            ) : null}
            {convId ? <CliControlCard convId={convId} /> : null}
            <QueuedMessages
              items={queued ?? []}
              onSteer={onSteerQueued}
              // Only one queue item can own the composer at a time. A second edit
              // would otherwise overwrite the first removed item's only draft.
              onEdit={onRemoveQueued && !queuedDraft ? editQueued : undefined}
              onRemove={onRemoveQueued}
            />
          </div>
          {/* A control that can't draw this chat's runtime must not take the
              window down with it. */}
          <MessageListBoundary key={convId ?? "new"}>
            <Composer
              variant="docked"
              focusToken={focusToken}
              draftKey={draftKey}
              disabled={disabled}
              streaming={isStreaming}
              conversationId={convId}
              workspaceDir={workspaceDir}
              defaultWorkspace={defaultWorkspace}
              onWorkspaceChange={onWorkspaceChange}
              onSend={sendFromComposer}
              onQueue={onQueue ? queueFromComposer : undefined}
              onSideChat={onSideChat}
              placeholder={runningPlaceholder}
              onSendFirstQueued={
                queued?.[0] && onSteerQueued
                  ? () => onSteerQueued(queued[0].id)
                  : undefined
              }
              onBash={onBash}
              onAbort={onAbort}
              draftRequest={queuedDraft?.request}
              onDraftRequestApplied={clearDraftRequest}
              quoteRequest={quoteRequest}
              onQuoteRequestApplied={clearQuoteRequest}
              backendSwitch={backendSwitch}
              onRequestBackendSwitch={onRequestBackendSwitch}
            />
          </MessageListBoundary>
        </div>
      </div>
    </WallpaperFrame>
  );
}

/** The shelf attached to the composer. Its side inset must stay larger than
 *  the composer's corner radius (rounded-2xl) so both ends land on the straight
 *  part of the top edge; it has no bottom border because the composer's own
 *  border is the seam. The entrance is a short decelerating rise: only the
 *  shelf animates, and the dock height follows synchronously so the list's end
 *  inset (and tail-follow) never drift. */
const DOCK_SHELF =
  "dock-glass mx-[1.375rem] flex flex-col divide-y divide-border/60 overflow-hidden rounded-t-2xl border border-b-0 border-border empty:hidden motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-200 motion-safe:ease-drawer";

function CompactionBar({ reason }: { reason: string | null }) {
  return (
    <div
      className="flex min-h-8 items-center gap-2 bg-sky-500/[0.06] px-3 py-1.5 text-xs text-muted-foreground"
    >
      <Spinner className="size-3 text-sky-600" />
      <span className="font-medium text-foreground">Compacting context…</span>
      {reason ? <span className="truncate">{reason}</span> : null}
    </div>
  );
}

/** Offer to pick an interrupted turn back up. Shown when the conversation's
 *  persisted run_state is "interrupted" — its last turn died mid-run (app
 *  quit, update restart, or crash) instead of settling. The boot sweep
 *  normally auto-resumes an interrupted run once, so reaching this banner
 *  means that automatic retry was already spent (the resumed run got cut
 *  down again) — the user decides whether to try once more. Resume continues
 *  the original task via the conversation's resumed session; dismiss just
 *  clears the marker. */
function InterruptedBar({
  onResume,
  onDismiss,
}: {
  onResume?: () => void;
  onDismiss?: () => void;
}) {
  return (
    <div
      className="flex min-h-8 items-center gap-2 bg-amber-500/[0.06] px-3 py-1.5 text-xs text-muted-foreground"
    >
      <span className="font-medium text-foreground">Run interrupted</span>
      <span className="min-w-0 truncate">
        The last run was cut short by a restart.
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5">
        {onResume ? (
          <button
            type="button"
            onClick={onResume}
            className="rounded-md bg-foreground px-2 py-0.5 font-medium text-background transition-opacity hover:opacity-85"
          >
            Resume
          </button>
        ) : null}
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            className="rounded-md border border-border px-2 py-0.5 font-medium text-foreground transition-colors hover:bg-foreground/[0.05]"
          >
            Dismiss
          </button>
        ) : null}
      </span>
    </div>
  );
}

