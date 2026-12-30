"use client";

import type { Dispatch, SetStateAction, RefObject } from "react";
import { useCallback } from "react";
import type { ConversationMode, SidebarView } from "@/components/sidebar/view-toggle";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { confirmArchive, reportStoppedJobs } from "@/lib/archive-chat";
import {
  useChatStore,
  copyCachedMessages,
  saveLastActive,
} from "@/lib/chat-store";
import { type Conversation } from "@/lib/types";
import {
  hideWorkspace,
  reorderRecentWorkspaces,
} from "@/lib/recent-workspaces";
import {
  threadTester,
  useCoordinatorStore,
  userConversations,
} from "@/lib/coordinator";
import { mergeConversation } from "./home-utils";

const FORK_RUNNING_MESSAGE =
  "This turn is still running. Fork from an earlier message, or wait for it to finish.";

export function useConversationActions({
  archiveConversation,
  setConversations,
  archivingWorkspacesRef,
  conversationsRef,
  archivingIdsRef,
  setDetailId,
  activeIdRef,
  pendingSelectRef,
  setActiveId,
  setBoardWorkspaceFilter,
  chatStore,
  refreshList,
  setRecentWorkspaces,
  setHiddenWorkspaces,
  setTemporaryWorkspaces,
  setWorkspaceDir,
  defaultWorkspace,
  setView,
  setFocusToken,
  applyReviewedRow,
  openInThreads,
  mode,
}: {
  archiveConversation: (c: Conversation) => Promise<void>;
  setConversations: Dispatch<SetStateAction<Conversation[]>>;
  archivingWorkspacesRef: RefObject<Set<string>>;
  conversationsRef: RefObject<Conversation[]>;
  archivingIdsRef: RefObject<Set<string>>;
  setDetailId: Dispatch<SetStateAction<string | null>>;
  activeIdRef: RefObject<string | null>;
  pendingSelectRef: RefObject<string | null>;
  setActiveId: Dispatch<SetStateAction<string | null>>;
  setBoardWorkspaceFilter: Dispatch<SetStateAction<string | null>>;
  chatStore: typeof useChatStore;
  refreshList: () => Promise<Conversation[]>;
  setRecentWorkspaces: Dispatch<SetStateAction<string[]>>;
  setHiddenWorkspaces: Dispatch<SetStateAction<string[]>>;
  setTemporaryWorkspaces: Dispatch<SetStateAction<string[]>>;
  setWorkspaceDir: Dispatch<SetStateAction<string | null>>;
  defaultWorkspace: string;
  setView: Dispatch<SetStateAction<SidebarView>>;
  setFocusToken: Dispatch<SetStateAction<number>>;
  applyReviewedRow: (u: Conversation) => void;
  /** Dock a thread in the Threads view, on its folder. */
  openInThreads: (c: Conversation) => void;
  mode: ConversationMode;
}) {
  const onArchive = useCallback(
    async (c: Conversation) => {
      try {
        await archiveConversation(c);
      } catch (e) {
        console.error("archiveConversation failed", e);
        toast.error("Couldn't archive that conversation.");
      }
    },
    [archiveConversation],
  );

  const onTogglePin = useCallback(async (c: Conversation) => {
    const pinned = c.pinnedAt == null;
    const pinnedAt = pinned ? Date.now() : null;
    // Optimistic: the row jumps to / leaves the pinned block immediately; the
    // persisted marker lands behind it (and is rolled back on failure).
    setConversations((cs) =>
      cs.map((x) => (x.id === c.id ? { ...x, pinnedAt } : x)),
    );
    try {
      await api.setConversationPinned(c.id, pinned);
    } catch (e) {
      console.error("setConversationPinned failed", e);
      setConversations((cs) =>
        cs.map((x) =>
          x.id === c.id ? { ...x, pinnedAt: c.pinnedAt ?? null } : x,
        ),
      );
      toast.error("Couldn't pin that conversation.");
    }
  }, []);

  const onRename = useCallback(async (c: Conversation, title: string) => {
    // Optimistic: the row retitles immediately; rolled back on failure.
    setConversations((cs) =>
      cs.map((x) => (x.id === c.id ? { ...x, title } : x)),
    );
    try {
      const updated = await api.renameConversation(c.id, title);
      setConversations((cs) =>
        cs.map((x) => (x.id === updated.id ? updated : x)),
      );
    } catch (e) {
      console.error("renameConversation failed", e);
      setConversations((cs) =>
        cs.map((x) => (x.id === c.id ? { ...x, title: c.title } : x)),
      );
      toast.error("Couldn't rename that conversation.");
    }
  }, []);

  const onRevealWorkspace = useCallback(async (dir: string) => {
    try {
      await api.openPath(dir);
    } catch (e) {
      console.error("reveal workspace failed", dir, e);
      toast.error("Couldn't reveal that folder.");
    }
  }, []);

  const onArchiveWorkspaceChats = useCallback(
    async (dir: string) => {
      if (archivingWorkspacesRef.current.has(dir)) return;
      // Only what the page lists: "archive all" in Chat must not take the
      // folder's threads (or its Cetus and Owner runs) with it.
      const { registry } = useCoordinatorStore.getState();
      const isThread = threadTester(registry);
      const shown = userConversations(conversationsRef.current, registry).filter(
        (c) => mode === "board" || isThread(c.id) === (mode === "threads"),
      );
      const targets = shown.filter(
        (c) =>
          c.workspaceDir === dir &&
          !c.archivedAt &&
          !archivingIdsRef.current.has(c.id),
      );
      if (targets.length === 0) return;
      if (!confirmArchive(targets.map((c) => c.id))) return;
      archivingWorkspacesRef.current.add(dir);
      const targetIds = new Set(targets.map((c) => c.id));
      for (const id of targetIds) archivingIdsRef.current.add(id);

      // Match single-chat archive semantics: the workspace vanishes at click
      // time, while the slower process cleanup / Codex sync finishes behind it.
      setConversations((cs) => cs.filter((c) => !targetIds.has(c.id)));
      setDetailId((id) => (id && targetIds.has(id) ? null : id));
      if (activeIdRef.current && targetIds.has(activeIdRef.current)) {
        pendingSelectRef.current = null;
        activeIdRef.current = null;
        saveLastActive(null);
        setActiveId(null);
      }
      setBoardWorkspaceFilter((filter) => (filter === dir ? null : filter));

      try {
        const results = await Promise.allSettled(
          targets.map((c) => api.archiveConversation(c.id, true)),
        );
        const store = chatStore.getState();
        results.forEach((result, index) => {
          if (result.status === "fulfilled") store.drop(targets[index].id);
        });
        reportStoppedJobs(
          results.reduce(
            (sum, r) =>
              sum + (r.status === "fulfilled" ? (r.value.stoppedJobs ?? 0) : 0),
            0,
          ),
        );
        const failed = results.find(
          (result): result is PromiseRejectedResult =>
            result.status === "rejected",
        );
        if (failed) throw failed.reason;
      } catch (e) {
        console.error("archive workspace chats failed", dir, e);
        // Some rows may have committed, so query the backend instead of blindly
        // restoring every optimistic removal. allSettled above guarantees the
        // reconciliation cannot race the remaining archive commands.
        await refreshList().catch(console.error);
        toast.error("Couldn't archive those chats.");
      } finally {
        for (const id of targetIds) archivingIdsRef.current.delete(id);
        archivingWorkspacesRef.current.delete(dir);
      }
    },
    [chatStore, refreshList, mode],
  );

  const onRemoveWorkspace = useCallback(
    (dir: string) => {
      const next = hideWorkspace(dir);
      setRecentWorkspaces(next.recent);
      setHiddenWorkspaces(next.hidden);
      // Temporary (automation) folders bypass the hidden list, so drop it
      // there too or Remove does nothing.
      setTemporaryWorkspaces((dirs) => dirs.filter((d) => d !== dir));
      setBoardWorkspaceFilter((filter) => (filter === dir ? null : filter));
      setWorkspaceDir((current) =>
        current === dir ? defaultWorkspace || null : current,
      );
      const active = conversationsRef.current.find(
        (c) => c.id === activeIdRef.current,
      );
      if (active?.workspaceDir === dir) {
        saveLastActive(null);
        setActiveId(null);
      }
    },
    [defaultWorkspace, setTemporaryWorkspaces],
  );

  const onReorderWorkspaces = useCallback((dirs: string[]) => {
    setRecentWorkspaces(reorderRecentWorkspaces(dirs));
  }, []);

  const onFork = useCallback(
    async (
      c: Conversation,
      messageKey?: string | null,
      messageIndex?: number | null,
    ) => {
      const store = chatStore.getState();
      const chat = store.chats[c.id];
      if (chat?.isStreaming || chat?.awaitingAssistant) {
        // Earlier turns are settled and safe to fork mid-run; only the turn
        // still being written (no user message after the target) has to wait.
        const target = messageKey
          ? chat.messages.findIndex((m) => m.key === messageKey)
          : -1;
        const settled =
          target >= 0 &&
          chat.messages.slice(target + 1).some((m) => m.role === "user");
        if (!settled) {
          toast.error(FORK_RUNNING_MESSAGE);
          return;
        }
      }
      try {
        const { conversation, messages } = await api.forkConversation(
          c.id,
          messageKey,
          messageIndex,
        );
        // A thread's fork is a thread too.
        const { registry, setRegistry } = useCoordinatorStore.getState();
        const isThread = threadTester(registry)(c.id);
        if (isThread) {
          setRegistry(await api.coordinatorPlace(conversation.id, "threads"));
        }
        setConversations((cs) => mergeConversation(cs, conversation));

        const liveCopy = store.cloneRendered(c.id, conversation.id, messageKey);
        if (!liveCopy) {
          const cached = await copyCachedMessages(c.id, conversation.id);
          if (cached && cached.length > 0) {
            chatStore.getState().hydrate(conversation.id, cached);
          } else {
            chatStore.getState().reset(conversation.id, messages);
          }
        }

        if (isThread) {
          openInThreads(conversation);
          return;
        }
        pendingSelectRef.current = conversation.id;
        setView("chat");
        setActiveId(conversation.id);
        setWorkspaceDir(conversation.workspaceDir);
        setFocusToken((t) => t + 1);
      } catch (e) {
        console.error("forkConversation failed", e);
        toast.error(
          String(e).includes("fork target turn is still running")
            ? FORK_RUNNING_MESSAGE
            : "Couldn't fork that conversation.",
        );
      }
    },
    [chatStore, openInThreads],
  );

  /** Move a chat to its folder's threads, where Cetus can pick it up. */
  const onMoveToThreads = useCallback(
    async (c: Conversation) => {
      try {
        const registry = await api.coordinatorPlace(c.id, "threads");
        useCoordinatorStore.getState().setRegistry(registry);
        openInThreads(c);
      } catch (e) {
        console.error("move to Threads failed", e);
        toast.error("Couldn't move that chat to Threads.");
      }
    },
    [openInThreads],
  );

  // --- Human-in-the-loop review (`cetus review` → "Needs review") ------

  /** Approve a pending-review task → it leaves "Needs review" for "Done". */
  const onApproveReview = useCallback(
    async (id: string) => {
      const previous = conversationsRef.current.find((c) => c.id === id);
      if (!previous) return;
      setConversations((cs) =>
        cs.map((c) => (c.id === id ? { ...c, reviewState: "approved" } : c)),
      );
      try {
        const updated = await api.setReviewState(id, "approved");
        applyReviewedRow(updated);
      } catch (e) {
        console.error(e);
        // Revert only if this optimistic value is still current; a newer event
        // or user action wins over this failed request.
        setConversations((cs) =>
          cs.map((c) =>
            c.id === id && c.reviewState === "approved"
              ? { ...c, reviewState: previous.reviewState }
              : c,
          ),
        );
        toast.error("Couldn't approve that conversation.");
      }
    },
    [applyReviewedRow],
  );

  /** "Request changes": open the conversation so the user can type feedback.
   *  The pending flag is cleared when they actually send (see maybeClearReview),
   *  so a card they merely peek at stays in "Needs review". */
  const onRequestChanges = useCallback((c: Conversation) => {
    setDetailId(c.id);
  }, []);

  /** Clear a conversation's review flag once the user sends it a fresh prompt —
   *  giving feedback (or just continuing) means it's no longer waiting on review.
   *  Reads the live conversations list via a ref so it stays cheap on every send. */
  const maybeClearReview = useCallback(
    (id: string) => {
      const c = conversationsRef.current.find((x) => x.id === id);
      if (c && c.reviewState !== "none") {
        api
          .setReviewState(id, "none")
          .then(applyReviewedRow)
          .catch(() => {});
      }
    },
    [applyReviewedRow],
  );
  return {
    maybeClearReview,
    onFork,
    onMoveToThreads,
    onRevealWorkspace,
    onArchiveWorkspaceChats,
    onRemoveWorkspace,
    onReorderWorkspaces,
    onArchive,
    onTogglePin,
    onRename,
    onApproveReview,
    onRequestChanges,
  };
}
