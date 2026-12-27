"use client";

import {
  listedConversations,
  threadTester,
  useCoordinatorStore,
  userConversations,
} from "@/lib/coordinator";
import { countActivity, useInputIds } from "@/lib/session-activity";
import { ActivityBadges } from "@/components/threads/activity-badges";
import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { ResourcesPopover } from "@/components/sidebar/resources-popover";
import { UsagePopover } from "@/components/sidebar/usage-popover";
import {
  Clock,
  MessageSquare,
  PanelLeft,
  PlusCircle,
  RefreshCw,
  Settings as SettingsIcon,
} from "lucide-react";
import { useOwnerAsks } from "@/lib/owner-asks";
import {
  useOpenOwnerInboxCount,
  useOwnersBootstrap,
  useOwnersStore,
} from "@/lib/owners-store";
import { BetaBadge } from "@/components/owners/beta-badge";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Kbd } from "@/components/ui/kbd";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  ModeSelect,
  type ConversationMode,
  type SidebarView,
} from "@/components/sidebar/view-toggle";
import { RsiIcon } from "@/components/owners/rsi-icon";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import {
  shortcutDisplay,
  useKeyboardShortcuts,
} from "@/lib/keyboard-shortcuts";
import { workspaceName } from "@/lib/paths";
import { useConversationAutoSort } from "@/lib/conversation-order";
import type { Conversation } from "@/lib/types";
import { useSidebarWidth, SidebarResizeHandle } from "./sidebar-width";
import { SIDEBAR_ROW_STATE_CLASS } from "./conversation-row";
import {
  groupByWorkspace,
  PINNED_GROUP_DIR,
  threadWorkspaceOrder,
} from "./workspace-grouping";
import { visibleConversationIds } from "@/lib/collapsed-workspaces";
import { isRemote, parseRemote, useRemoteHosts } from "@/lib/remote-hosts";
import { hostCollapseKey, RemoteHostSection } from "./remote-host-section";
import { ChatSlotHintsProvider, useChatSlotHints } from "./chat-slot-hints";
import {
  WorkspaceFilterButton,
  WorkspaceFilterMenu,
  SortableWorkspaceFilterRow,
  WorkspaceDragGhost,
  PinnedGroupView,
  WorkspaceGroupView,
  SortableWorkspaceGroup,
} from "./workspace-groups";

interface Props {
  conversations: Conversation[];
  activeId: string | null;
  streamingIds: Set<string>;
  unreadCompletedIds: Set<string>;
  workspaceDirs: string[];
  hiddenWorkspaceDirs: string[];
  collapsedWorkspaceDirs: ReadonlySet<string>;
  /** Workspaces whose chat list is expanded past WORKSPACE_VISIBLE_LIMIT. */
  expandedWorkspaceDirs: ReadonlySet<string>;
  /** The backend's default workspace dir. Rendered as the standalone "Chat"
   *  section rather than a folder — users shouldn't perceive it as one. */
  defaultWorkspace: string;
  /** The page showing — a conversation mode, or Automations. */
  view: SidebarView;
  /** The conversation mode the sidebar's list follows; kept while the
   *  Automations page is up. */
  mode: ConversationMode;
  onViewChange: (v: SidebarView) => void;
  workspaceFilter: string | null;
  onWorkspaceFilterChange: (dir: string | null) => void;
  onSelect: (id: string) => void;
  onNewTask: () => void;
  onNew: (workspaceDir?: string) => void;
  onRevealWorkspace: (dir: string) => void;
  onArchiveWorkspaceChats: (dir: string) => void;
  onRemoveWorkspace: (dir: string) => void;
  /** Persist a drag-reordered list of the non-default workspace folders. */
  onReorderWorkspaces: (dirs: string[]) => void;
  onToggleWorkspaceCollapsed: (dir: string) => void;
  onToggleWorkspaceExpanded: (dir: string) => void;
  onArchive: (c: Conversation) => void;
  onTogglePin: (c: Conversation) => void;
  onHandToCetus: (c: Conversation) => void;
  onRename: (c: Conversation, title: string) => void;
  onOpenSettings: () => void;
  /** Version of a downloaded-but-not-yet-applied update, or null. When set, a
   *  "Restart to update" button appears above Settings. */
  updateReadyVersion?: string | null;
  onRestartToUpdate?: () => void;
}

export const AppSidebar = memo(function AppSidebar({
  conversations,
  activeId,
  streamingIds,
  unreadCompletedIds,
  workspaceDirs,
  hiddenWorkspaceDirs,
  collapsedWorkspaceDirs,
  expandedWorkspaceDirs,
  defaultWorkspace,
  view,
  mode,
  onViewChange,
  workspaceFilter,
  onWorkspaceFilterChange,
  onSelect,
  onNewTask,
  onNew,
  onRevealWorkspace,
  onArchiveWorkspaceChats,
  onRemoveWorkspace,
  onReorderWorkspaces,
  onToggleWorkspaceCollapsed,
  onToggleWorkspaceExpanded,
  onArchive,
  onTogglePin,
  onHandToCetus,
  onRename,
  onOpenSettings,
  updateReadyVersion,
  onRestartToUpdate,
}: Props) {
  const { t } = useTranslation("sidebar");
  const shortcuts = useKeyboardShortcuts();
  // The list keeps the mode's shape under Automations, but nothing in it is
  // the page being shown, so no row reads as selected.
  const onAutomations = view === "automations" || view === "owners";
  useOwnersBootstrap();
  // Filed inbox items plus runs blocked mid-turn on a question or permission.
  const openOwnerInbox = useOpenOwnerInboxCount();
  const owners = useOwnersStore((s) => s.owners);
  const ownerAsks = useOwnerAsks(conversations);
  const ownerInbox = owners.reduce(
    (n, o) => n + ownerAsks(o.id).length,
    openOwnerInbox,
  );
  const shortcutLabels = useMemo(
    () => ({
      newChat: shortcutDisplay(shortcuts.newChat),
      archiveChat: shortcutDisplay(shortcuts.archiveChat),
      toggleSidebar: shortcutDisplay(shortcuts.toggleSidebar),
      openAutomations: shortcutDisplay(shortcuts.openAutomations),
      openOwners: shortcutDisplay(shortcuts.openOwners),
    }),
    [shortcuts],
  );
  const { width, startResize, resetWidth } = useSidebarWidth();
  const { open: sidebarOpen, setOpen: setSidebarOpen } = useSidebar();
  const autoSortConversations = useConversationAutoSort();
  // Chat lists chats; threads (and each folder's Cetus) live in the Threads
  // view. The folder lists of Kanban and Threads cover every folder with a
  // session of either kind.
  const registry = useCoordinatorStore((s) => s.registry);
  const listed = useMemo(
    () =>
      mode === "chat"
        ? listedConversations(conversations, registry)
        : userConversations(conversations, registry),
    [mode, conversations, registry],
  );
  // The sessions the mode's page shows: badges and "archive all" count these.
  const pageSessions = useMemo(() => {
    if (mode !== "threads") return listed;
    const isThread = threadTester(registry);
    return listed.filter((c) => isThread(c.id));
  }, [mode, listed, registry]);
  const dirsWithSessions = useMemo(
    () => new Set(pageSessions.map((c) => c.workspaceDir)),
    [pageSessions],
  );
  // Paired Macs: their folders (in their own order) join the list after
  // ours, so an empty folder over there can still start a chat.
  const remoteHostList = useRemoteHosts((s) => s.hosts);
  const remoteLayouts = useRemoteHosts((s) => s.layouts);
  const allWorkspaceDirs = useMemo(() => {
    const extra = remoteHostList.flatMap((h) => {
      const layout = remoteLayouts[h.id];
      if (!layout) return [];
      return [layout.defaultWorkspace, ...layout.dirs].filter(Boolean);
    });
    return extra.length ? [...workspaceDirs, ...extra] : workspaceDirs;
  }, [workspaceDirs, remoteHostList, remoteLayouts]);
  const groups = useMemo(
    () =>
      groupByWorkspace(
        listed,
        allWorkspaceDirs,
        hiddenWorkspaceDirs,
        defaultWorkspace,
        autoSortConversations,
        registry.threads,
      ),
    [
      listed,
      allWorkspaceDirs,
      hiddenWorkspaceDirs,
      defaultWorkspace,
      autoSortConversations,
      registry,
    ],
  );
  // The default workspace surfaces as the standalone "Chat" section, pinned
  // first; only the real workspace folders below it are draggable. Keep a
  // synthetic empty group during the first paint while the backend's default
  // directory is still resolving, so the Chat section never disappears.
  const workspaceActions = {
    onRevealWorkspace,
    onArchiveWorkspaceChats,
    onRemoveWorkspace,
  };
  const defaultGroup = useMemo(
    () =>
      groups.find((g) => g.dir === defaultWorkspace) ?? {
        dir: defaultWorkspace,
        items: [],
      },
    [groups, defaultWorkspace],
  );
  // Global pinned chats surface as their own section above everything; the
  // group exists only while something is pinned (see groupByWorkspace).
  const pinnedGroup = useMemo(
    () => groups.find((g) => g.dir === PINNED_GROUP_DIR) ?? null,
    [groups],
  );
  const folderGroups = useMemo(
    () =>
      groups.filter(
        (g) =>
          g.dir !== defaultWorkspace &&
          g.dir !== PINNED_GROUP_DIR &&
          !isRemote(g.dir),
      ),
    [groups, defaultWorkspace],
  );
  // One block per paired Mac: its "Chat" section first, then its folders.
  const remoteSections = useMemo(
    () =>
      remoteHostList.map((host) => {
        const layout = remoteLayouts[host.id];
        const own = groups.filter((g) => parseRemote(g.dir)?.hostId === host.id);
        const def = own.find((g) => g.dir === layout?.defaultWorkspace);
        return {
          host,
          defaultDir: layout?.defaultWorkspace ?? "",
          groups: def ? [def, ...own.filter((g) => g !== def)] : own,
        };
      }),
    [remoteHostList, remoteLayouts, groups],
  );
  // Same visual order the ⌘1…⌘9 handler walks (see use-home-state).
  const visibleChatIds = useMemo(
    () =>
      visibleConversationIds(
        groups,
        collapsedWorkspaceDirs,
        expandedWorkspaceDirs,
      ),
    [groups, collapsedWorkspaceDirs, expandedWorkspaceDirs],
  );
  const chatSlotHints = useChatSlotHints(visibleChatIds, shortcuts);
  // In Threads, ⌘1…⌘9 open folders instead of chats (see use-home-keyboard-
  // shortcuts); the same held-modifier reveal labels the folder rows.
  const threadWorkspaceDirs = useMemo(
    () =>
      mode === "threads"
        ? threadWorkspaceOrder(
            groups.map((g) => g.dir),
            defaultWorkspace,
          )
        : [],
    [mode, groups, defaultWorkspace],
  );
  const workspaceSlotHints = useChatSlotHints(threadWorkspaceDirs, shortcuts);
  const sortableIds = useMemo(
    () => folderGroups.map((g) => g.dir),
    [folderGroups],
  );
  // A short hold before a press becomes a drag, so clicks/scrolls on a folder
  // header don't start a reorder. The tolerance lets a tiny jitter through.
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
  );
  // The Kanban / Threads folder list has no collapse toggle to protect, so a
  // drag starts as soon as the pointer moves a few pixels — no hold to learn.
  const filterSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const [activeDragDir, setActiveDragDir] = useState<string | null>(null);
  // Releasing a reorder drag fires a click on the folder header (it's both the
  // drag handle and the collapse toggle), which would fold the group you just
  // dropped. Stamp drag-end and swallow toggles that land right after it.
  const lastDragEndAtRef = useRef(0);
  const toggleCollapsed = useCallback(
    (dir: string) => {
      if (Date.now() - lastDragEndAtRef.current < 250) return;
      onToggleWorkspaceCollapsed(dir);
    },
    [onToggleWorkspaceCollapsed],
  );
  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      setActiveDragDir(null);
      lastDragEndAtRef.current = Date.now();
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const from = sortableIds.indexOf(String(active.id));
      const to = sortableIds.indexOf(String(over.id));
      if (from === -1 || to === -1) return;
      const next = sortableIds.slice();
      next.splice(from, 1);
      next.splice(to, 0, String(active.id));
      onReorderWorkspaces(next);
    },
    [sortableIds, onReorderWorkspaces],
  );
  const inputIds = useInputIds();
  const workspaceActivity = useMemo(
    () =>
      countActivity(pageSessions, streamingIds, unreadCompletedIds, inputIds),
    [pageSessions, streamingIds, unreadCompletedIds, inputIds],
  );

  return (
    <Sidebar
      collapsible="none"
      style={{ "--sidebar-width": `${width}px` } as CSSProperties}
      className={cn(
        // `relative` anchors the drag-to-resize handle pinned to the right edge.
        "relative",
        // Collapsed = focus mode. Hide rather than unmount so the list keeps
        // its scroll position and the dnd/resize state survives a round trip.
        !sidebarOpen && "hidden",
        // Solid sidebar token, no backdrop-filter: the shell root already paints
        // opaque bg-sidebar, so the old translucent+blurred surface only blurred
        // a flat color while forcing a GPU recomposite of the whole strip on
        // every repaint (and it compounded with a long conversation list into
        // scroll jank).
        "bg-sidebar",
        // The row archive action is a shared primitive that ships a 20px box +
        // 16px glyph; trim it a notch so the hover cluster stays lighter than
        // the row's own leading icon. Scoped to this sidebar.
        "[&_[data-slot=sidebar-menu-action]]:w-4! [&_[data-slot=sidebar-menu-action]_svg]:size-3.5!",
        // Row state tones (SIDEBAR_ROW_STATE_CLASS): hover is a faint ink
        // wash; selected is a raised card in light mode and a firmer wash in
        // dark mode, so the open chat and the hovered one never look alike.
        "[--row-hover:color-mix(in_oklab,var(--ink)_5%,var(--sidebar))] [--row-active:var(--background)]",
        "dark:[--row-hover:color-mix(in_oklab,var(--ink)_7%,var(--sidebar))] dark:[--row-active:color-mix(in_oklab,var(--ink)_12%,var(--sidebar))]",
        // Keyboard focus rings sit inside rows and headers: an outset ring
        // spills under the neighbouring row (they're 1px apart) and gets cut
        // by the scroll container at the list's ends.
        "[&_[data-slot=sidebar-menu-button]:focus-visible]:ring-inset [&_[data-slot=sidebar-menu-button]:focus-visible]:ring-[1.5px] [&_[data-slot=sidebar-menu-button]:focus-visible]:ring-sidebar-ring/70",
        "[&_[data-slot=sidebar-group-label]:focus-visible]:ring-inset [&_[data-slot=sidebar-group-label]:focus-visible]:ring-[1.5px] [&_[data-slot=sidebar-group-label]:focus-visible]:ring-sidebar-ring/70",
      )}
    >
      {/* Three bands, Paseo-style: navigation on top, sessions in the middle,
          utilities pinned at the bottom — hairlines keep them apart. */}
      <SidebarHeader className="gap-1 border-b border-sidebar-border/70 pb-2">
        {/* Clears the macOS traffic lights (overlay title bar) and doubles as a
            window drag handle, since there's no native title bar to grab. */}
        <div data-drag-region className="h-6 w-full shrink-0" />
        {/* Brand, Automations and New chat/task share one menu so all four
            rows sit at the same spacing, icon size and type. Automations is
            its own page (scheduled prompts), not a layout of the
            conversations: it swaps the main area and leaves the mode — and so
            the list below — alone. New chat/task follows as an action; Threads
            has none, its feed's composer is where threads start. */}
        <SidebarMenu>
          <SidebarMenuItem>
            {/* Not a destination — it's just the brand mark, so render it as a
                plain row (no hover/active state, no pointer cursor). */}
            <SidebarMenuButton
              asChild
              className="cursor-default text-sidebar-foreground/75 hover:bg-transparent hover:text-sidebar-foreground/75 active:bg-transparent active:text-sidebar-foreground/75"
            >
              <div>
                <span className="translate-y-px font-serif text-[15px] italic leading-none [-webkit-text-stroke:0.35px_currentColor]">Cetus</span>
                {/* Collapse lives at the sidebar's top-right; when hidden, the
                    matching expand button appears at the content card's
                    top-left (page.tsx header). */}
                {/* Pull the 24px hit area out by its padding so the glyph's
                    right edge lines up with the chevron and shortcut hints
                    in the rows below. */}
                <span className="-mr-[5px] ml-auto">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => setSidebarOpen(false)}
                        data-testid="sidebar-collapse"
                        className={cn(
                          "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-hidden transition-colors",
                          "hover:bg-sidebar-foreground/10 hover:text-sidebar-foreground",
                          "focus-visible:ring-[1.5px] focus-visible:ring-inset focus-visible:ring-sidebar-ring/70",
                        )}
                      >
                        <PanelLeft className="size-3.5" />
                        <span className="sr-only">{t("toggleSidebar")}</span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right">
                      <span>{t("toggleSidebar")}</span>
                      <Kbd>{shortcutLabels.toggleSidebar}</Kbd>
                    </TooltipContent>
                  </Tooltip>
                </span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <ModeSelect mode={mode} onChange={onViewChange} />
          </SidebarMenuItem>
          <SidebarMenuItem>
            {/* Owners: long-running agents that own a goal. The count is
                requests from owners waiting on the user; it takes the shortcut
                hint's place, as the row has no room for both. */}
            <SidebarMenuButton
              tooltip={t("nav.owners")}
              isActive={view === "owners"}
              onClick={() => onViewChange("owners")}
              className={SIDEBAR_ROW_STATE_CLASS}
            >
              <RsiIcon />
              <span>{t("nav.owners")}</span>
              <BetaBadge />
              {ownerInbox > 0 ? (
                <span className="ml-auto rounded-full bg-amber-500/15 px-1.5 text-[11px] tabular-nums text-amber-700 dark:text-amber-300">
                  {ownerInbox}
                </span>
              ) : (
                <Kbd className="ml-auto border-transparent">
                  {shortcutLabels.openOwners}
                </Kbd>
              )}
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip={t("nav.automations")}
              isActive={view === "automations"}
              onClick={() => onViewChange("automations")}
              className={SIDEBAR_ROW_STATE_CLASS}
            >
              <Clock />
              <span>{t("nav.automations")}</span>
              <Kbd className="ml-auto border-transparent">
                {shortcutLabels.openAutomations}
              </Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
          {mode !== "threads" && (
            <SidebarMenuItem>
              {/* No hover tooltip: the row already carries its label and
                  shortcut, like its neighbours. Kanban creates a task; the
                  chat list starts a chat. */}
              <SidebarMenuButton
                onClick={onNewTask}
                className={cn("min-w-8", SIDEBAR_ROW_STATE_CLASS)}
              >
                <PlusCircle />
                <span>{t(mode === "board" ? "new.task" : "new.chat")}</span>
                <Kbd className="ml-auto border-transparent">
                  {shortcutLabels.newChat}
                </Kbd>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarHeader>

      {/* The list fades out at its scroll edges instead of being cut mid-row
          by the header / footer hairlines. A static mask on the scroller
          only: the content scrolls under it with no per-row cost. The bottom
          padding clears the 14px fade, so at full scroll the last row is
          fully legible. */}
      <SidebarContent className="pt-1 pb-3 [mask-image:linear-gradient(to_bottom,transparent,black_8px,black_calc(100%-14px),transparent)]">
        {mode === "board" || mode === "threads" ? (
          <SidebarGroup>
            {/* The one true section heading here; folder rows below are
                sentence-case, so the label reads as a caption above them. */}
            <SidebarGroupLabel className="text-2xs font-semibold uppercase tracking-[0.06em] text-muted-foreground/70">
              {t("section.workspaces")}
            </SidebarGroupLabel>
            <SidebarMenu>
              {/* "All workspaces" is a pseudo-filter (null), pinned at the very
                  top and never reorderable. Kanban only — a Threads feed is
                  always one folder. */}
              {mode === "board" && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    onClick={() => onWorkspaceFilterChange(null)}
                    isActive={!onAutomations && workspaceFilter === null}
                    className={SIDEBAR_ROW_STATE_CLASS}
                  >
                    <span className="truncate">{t("workspace.all")}</span>
                    <ActivityBadges
                      counts={workspaceActivity.get(null)}
                      className="ml-auto text-muted-foreground"
                    />
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
              {/* "Chat" (the default workspace) is pinned below "All" and never
                  reorderable — it isn't a folder to the user. */}
              <SidebarMenuItem>
                <WorkspaceFilterButton
                  label={t("workspace.default")}
                  icon={<MessageSquare />}
                  activity={workspaceActivity.get(defaultGroup.dir)}
                  hint={workspaceSlotHints?.get(defaultGroup.dir)}
                  active={!onAutomations && workspaceFilter === defaultGroup.dir}
                  onSelect={() => onWorkspaceFilterChange(defaultGroup.dir)}
                  menu={
                    <WorkspaceFilterMenu
                      dir={defaultGroup.dir}
                      isDefault
                      empty={!dirsWithSessions.has(defaultGroup.dir)}
                      {...workspaceActions}
                    />
                  }
                />
              </SidebarMenuItem>
              <DndContext
                sensors={filterSensors}
                collisionDetection={closestCenter}
                onDragStart={(e) => setActiveDragDir(String(e.active.id))}
                onDragCancel={() => setActiveDragDir(null)}
                onDragEnd={handleDragEnd}
              >
                <SortableContext
                  items={sortableIds}
                  strategy={verticalListSortingStrategy}
                >
                  {folderGroups.map((g) => (
                    <SortableWorkspaceFilterRow
                      key={g.dir}
                      dir={g.dir}
                      label={workspaceName(g.dir)}
                      activity={workspaceActivity.get(g.dir)}
                      hint={workspaceSlotHints?.get(g.dir)}
                      active={!onAutomations && workspaceFilter === g.dir}
                      onSelect={() => {
                        // Dropping a dragged row also clicks it; that's a
                        // reorder, not a pick.
                        if (Date.now() - lastDragEndAtRef.current < 250) return;
                        onWorkspaceFilterChange(g.dir);
                      }}
                      menu={
                        <WorkspaceFilterMenu
                          dir={g.dir}
                          isDefault={false}
                          empty={!dirsWithSessions.has(g.dir)}
                          {...workspaceActions}
                        />
                      }
                    />
                  ))}
                </SortableContext>
                {typeof document !== "undefined" &&
                  createPortal(
                    <DragOverlay dropAnimation={null}>
                      {activeDragDir ? (
                        <WorkspaceDragGhost
                          dir={activeDragDir}
                          label={workspaceName(activeDragDir)}
                        />
                      ) : null}
                    </DragOverlay>,
                    document.body,
                  )}
              </DndContext>
            </SidebarMenu>
          </SidebarGroup>
        ) : (
          <ChatSlotHintsProvider value={chatSlotHints}>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={(e) => setActiveDragDir(String(e.active.id))}
              onDragCancel={() => setActiveDragDir(null)}
              onDragEnd={handleDragEnd}
            >
              {/* Global "Pinned" section — only exists while something is
                  pinned, and always sits above every workspace group. */}
              {pinnedGroup && (
                <SidebarGroup>
                  <PinnedGroupView
                    items={pinnedGroup.items}
                    collapsed={collapsedWorkspaceDirs.has(PINNED_GROUP_DIR)}
                    onToggleCollapse={toggleCollapsed}
                    expanded={expandedWorkspaceDirs.has(PINNED_GROUP_DIR)}
                    onToggleExpanded={onToggleWorkspaceExpanded}
                    activeId={activeId}
                    streamingIds={streamingIds}
                    unreadCompletedIds={unreadCompletedIds}
                    inputIds={inputIds}
                    archiveShortcut={shortcutLabels.archiveChat}
                    onSelect={onSelect}
                    onArchive={onArchive}
                    onTogglePin={onTogglePin}
                    onHandToCetus={onHandToCetus}
                    onRename={onRename}
                  />
                </SidebarGroup>
              )}
              {/* "Chat" (the default workspace) is pinned first, outside the
                  sortable list — it reads as a plain section, not a folder. */}
              <SidebarGroup>
                <WorkspaceGroupView
                  group={defaultGroup}
                  label={t("workspace.default")}
                  isDefault
                  collapsed={collapsedWorkspaceDirs.has(defaultGroup.dir)}
                  onToggleCollapse={toggleCollapsed}
                  expanded={expandedWorkspaceDirs.has(defaultGroup.dir)}
                  onToggleExpanded={onToggleWorkspaceExpanded}
                  activeId={activeId}
                  streamingIds={streamingIds}
                  unreadCompletedIds={unreadCompletedIds}
                  inputIds={inputIds}
                  archiveShortcut={shortcutLabels.archiveChat}
                  firstRun={listed.length === 0}
                  newChatShortcut={shortcutLabels.newChat}
                  onNew={onNew}
                  onSelect={onSelect}
                  onArchive={onArchive}
                  onTogglePin={onTogglePin}
                    onHandToCetus={onHandToCetus}
                  onRename={onRename}
                  onRevealWorkspace={onRevealWorkspace}
                  onArchiveWorkspaceChats={onArchiveWorkspaceChats}
                  onRemoveWorkspace={onRemoveWorkspace}
                />
              </SidebarGroup>
              <SortableContext
                items={sortableIds}
                strategy={verticalListSortingStrategy}
              >
                {folderGroups.map((g) => (
                  <SortableWorkspaceGroup
                    key={g.dir}
                    group={g}
                    label={workspaceName(g.dir)}
                    collapsed={collapsedWorkspaceDirs.has(g.dir)}
                    onToggleCollapse={toggleCollapsed}
                    expanded={expandedWorkspaceDirs.has(g.dir)}
                    onToggleExpanded={onToggleWorkspaceExpanded}
                    activeId={activeId}
                    streamingIds={streamingIds}
                    unreadCompletedIds={unreadCompletedIds}
                    inputIds={inputIds}
                    archiveShortcut={shortcutLabels.archiveChat}
                    onNew={onNew}
                    onSelect={onSelect}
                    onArchive={onArchive}
                    onTogglePin={onTogglePin}
                    onHandToCetus={onHandToCetus}
                    onRename={onRename}
                    onRevealWorkspace={onRevealWorkspace}
                    onArchiveWorkspaceChats={onArchiveWorkspaceChats}
                    onRemoveWorkspace={onRemoveWorkspace}
                  />
                ))}
              </SortableContext>
              {remoteSections.map(({ host, defaultDir, groups: hostGroups }) => (
                <RemoteHostSection
                  key={host.id}
                  host={host}
                  collapsed={collapsedWorkspaceDirs.has(hostCollapseKey(host.id))}
                  onToggleCollapse={toggleCollapsed}
                >
                  {hostGroups.map((g) => (
                    <SidebarGroup key={g.dir} className="py-1">
                      <WorkspaceGroupView
                        group={g}
                        label={
                          g.dir === defaultDir
                            ? t("workspace.default")
                            : workspaceName(g.dir)
                        }
                        isDefault={g.dir === defaultDir}
                        remote
                        collapsed={collapsedWorkspaceDirs.has(g.dir)}
                        onToggleCollapse={toggleCollapsed}
                        expanded={expandedWorkspaceDirs.has(g.dir)}
                        onToggleExpanded={onToggleWorkspaceExpanded}
                        activeId={activeId}
                        streamingIds={streamingIds}
                        unreadCompletedIds={unreadCompletedIds}
                        inputIds={inputIds}
                        archiveShortcut={shortcutLabels.archiveChat}
                        onNew={onNew}
                        onSelect={onSelect}
                        onArchive={onArchive}
                        onTogglePin={onTogglePin}
                    onHandToCetus={onHandToCetus}
                        onRename={onRename}
                        onRevealWorkspace={onRevealWorkspace}
                        onArchiveWorkspaceChats={onArchiveWorkspaceChats}
                        onRemoveWorkspace={onRemoveWorkspace}
                      />
                    </SidebarGroup>
                  ))}
                </RemoteHostSection>
              ))}
              {typeof document !== "undefined" &&
                createPortal(
                  <DragOverlay dropAnimation={null}>
                    {activeDragDir ? (
                      <WorkspaceDragGhost dir={activeDragDir} label={workspaceName(activeDragDir)} />
                    ) : null}
                  </DragOverlay>,
                  document.body,
                )}
            </DndContext>
          </ChatSlotHintsProvider>
        )}
      </SidebarContent>

      {/* Pinned below the scroll area so Settings is always reachable, even
          with a long conversation list. */}
      <SidebarFooter className="border-t border-sidebar-border/70">
        <SidebarMenu>
          {/* Appears only once an update is downloaded and waiting — a one-click
              relaunch to apply it, pinned right above Settings. */}
          {updateReadyVersion && (
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={onRestartToUpdate}
                tooltip={t("update.restart.tooltip", {
                  version: updateReadyVersion,
                })}
                className="bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary active:bg-primary/15 active:text-primary"
              >
                <RefreshCw />
                <span>{t("update.restart.label")}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          <SidebarMenuItem className="flex items-center gap-1">
            <SidebarMenuButton
              onClick={onOpenSettings}
              tooltip={t("nav.settings")}
              className="min-w-0 flex-1"
            >
              <SettingsIcon />
              <span>{t("nav.settings")}</span>
            </SidebarMenuButton>
            {/* Usage + Resources sit beside Settings as icon-only readouts —
                status, not nav destinations. */}
            <UsagePopover />
            <ResourcesPopover onSelectConversation={onSelect} />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarResizeHandle onResizeStart={startResize} onReset={resetWidth} />
    </Sidebar>
  );
});

export { PINNED_GROUP_DIR } from "./workspace-grouping";

export { groupByWorkspace } from "./workspace-grouping";
