"use client";

import { countActivity, type ActivityCounts } from "@/lib/session-activity";
import { ActivityBadges } from "@/components/threads/activity-badges";
import {
  useMemo,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderSearch,
  FolderX,
  MessageSquare,
  MoreHorizontal,
  Pin,
  PlusCircle,
  Smile,
  SquarePen,
  X,
} from "lucide-react";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";
import { Kbd } from "@/components/ui/kbd";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useTranslation } from "@/lib/i18n";
import {
  visibleGroupItems,
  WORKSPACE_VISIBLE_LIMIT,
} from "@/lib/collapsed-workspaces";
import { useCoordinatorStore } from "@/lib/coordinator";
import type { Conversation } from "@/lib/types";
import { PINNED_GROUP_DIR } from "./workspace-grouping";
import { ConversationRow, SIDEBAR_ROW_STATE_CLASS } from "./conversation-row";
import { toast } from "sonner";
import { locateFolder, useMissingFolders } from "@/lib/folder-health";
import {
  folderAvatarMenuCloseAutoFocus,
  requestFolderAvatarEditor,
} from "@/lib/folder-avatar-prefs";
import { FolderAvatar } from "./folder-avatar";

function onLocateFolder(dir: string) {
  locateFolder(dir).catch((e) => toast.error(String(e)));
}

// The folder row's "active" look (accent header + revealed action icons) shows
// on hover, while its dropdown is open, or under *keyboard* focus. We key off
// `:has(:focus-visible)` rather than `:focus-within` on purpose: when a menu is
// dismissed by mouse, Radix returns focus to the trigger, and `:focus-within`
// would leave the whole row stuck in its hover state until you clicked away.
// Same `--row-hover` tone as the chat rows (see SIDEBAR_ROW_STATE_CLASS); a
// folder header is never "selected", so it has no raised card state.
const ROW_ACCENT_CLASS =
  "group-hover/project-row:bg-[var(--row-hover)] group-hover/project-row:text-sidebar-foreground " +
  "group-has-[[data-state=open]]/project-row:bg-[var(--row-hover)] group-has-[[data-state=open]]/project-row:text-sidebar-foreground " +
  "group-has-[:focus-visible]/project-row:bg-[var(--row-hover)] group-has-[:focus-visible]/project-row:text-sidebar-foreground";

// Real 24px targets with their own hover fill, matching the Kanban / Threads
// filter rows' ⋯ (WorkspaceFilterMenu), so they read as buttons.
const ROW_ACTION_CLASS =
  "fade-layer flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-hidden transition-[opacity,background-color] " +
  "hover:bg-sidebar-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-[1.5px] focus-visible:ring-inset focus-visible:ring-sidebar-ring/70 " +
  "data-[state=open]:bg-sidebar-foreground/10 data-[state=open]:text-foreground " +
  "group-hover/project-row:opacity-100 group-has-[[data-state=open]]/project-row:opacity-100 group-has-[:focus-visible]/project-row:opacity-100";

// While a header's actions show, anything parked in their spot steps aside.
const YIELD_TO_ROW_ACTIONS =
  "group-hover/project-row:invisible group-has-[[data-state=open]]/project-row:invisible group-has-[:focus-visible]/project-row:invisible";

/** What a folded section hides: its running / waiting / unread chats as
 *  activity dots, or just how many chats are inside when it's quiet. Sits in
 *  the header's action slot and yields to the actions on hover. */
function FoldedSummary({
  items,
  streamingIds,
  unreadCompletedIds,
  inputIds,
  yieldToActions = true,
  className,
}: {
  items: Conversation[];
  streamingIds: Set<string>;
  unreadCompletedIds: Set<string>;
  inputIds: Set<string>;
  /** False for headers without hover actions (Pinned): nothing to yield to. */
  yieldToActions?: boolean;
  className?: string;
}) {
  // Counted over the group's own rows (not per workspaceDir), so pinned chats
  // that moved up to the Pinned section aren't double-counted here.
  const activity = useMemo(
    () =>
      countActivity(items, streamingIds, unreadCompletedIds, inputIds).get(
        null,
      ),
    [items, streamingIds, unreadCompletedIds, inputIds],
  );
  if (items.length === 0) return null;
  return (
    <span
      className={cn(
        "pointer-events-none absolute right-3 top-1/2 flex -translate-y-1/2 items-center",
        yieldToActions && YIELD_TO_ROW_ACTIONS,
        className,
      )}
    >
      {activity ? (
        <ActivityBadges counts={activity} className="text-muted-foreground" />
      ) : (
        <span className="text-2xs tabular-nums text-muted-foreground/70">
          {items.length}
        </span>
      )}
    </span>
  );
}

/** "Show more (n)" / "Show less" under a long group, indented with the rows. */
function ShowMoreRow({
  expanded,
  hiddenCount,
  onToggle,
}: {
  expanded: boolean;
  hiddenCount: number;
  onToggle: () => void;
}) {
  const { t } = useTranslation("sidebar");
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        onClick={onToggle}
        aria-expanded={expanded}
        className={cn(
          "h-7 pl-[30px] text-xs text-muted-foreground hover:text-foreground",
          SIDEBAR_ROW_STATE_CLASS,
        )}
      >
        <span>
          {expanded
            ? t("chats.showLess")
            : t("chats.showMore", { count: hiddenCount })}
        </span>
        <ChevronDown
          className={cn(
            "!size-3 opacity-60 transition-transform duration-150 motion-reduce:transition-none",
            expanded && "rotate-180",
          )}
        />
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

// Expanding a section eases its rows in (collapse stays instant: the rows
// unmount, so folded groups cost nothing).
const REVEAL_CLASS =
  "animate-in fade-in-0 slide-in-from-top-1 duration-150 ease-out motion-reduce:animate-none";

/** A 12px header glyph in a 16px box, so labels line up with the folder
 *  avatars beside them. */
function HeaderGlyph({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "mr-1.5 flex size-4 shrink-0 items-center justify-center [&>svg]:size-3",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A section header's fold cue, trailing the name like the phone app's:
 *  always shown while folded (rows are hidden), on hover otherwise. Always
 *  mounted so folding rotates it rather than swapping it in. */
function FoldChevron({ collapsed }: { collapsed: boolean }) {
  return (
    <ChevronRight
      className={cn(
        "fade-layer ml-1 !size-3 shrink-0 opacity-60 transition-[transform,opacity] duration-150 ease-out motion-reduce:transition-none",
        !collapsed &&
          "rotate-90 opacity-0 group-hover/project-row:opacity-60 group-has-[:focus-visible]/project-row:opacity-60",
      )}
    />
  );
}

/** A folder's ⋯ menu entries, shared by the Chats list's folder headers and
 *  the Kanban / Threads filter rows. Reveal / Remove are folder actions — the
 *  standalone Chat section keeps only Archive so it never reads as a folder. */
function WorkspaceMenuItems({
  dir,
  isDefault,
  empty,
  onRevealWorkspace,
  onArchiveWorkspaceChats,
  onRemoveWorkspace,
}: WorkspaceActions & { dir: string; isDefault: boolean; empty: boolean }) {
  const { t } = useTranslation("sidebar");
  const missing = useMissingFolders().has(dir);
  return (
    <>
      {!isDefault && missing && (
        <DropdownMenuItem onSelect={() => onLocateFolder(dir)}>
          <FolderSearch />
          <span>{t("action.locate")}</span>
        </DropdownMenuItem>
      )}
      {!isDefault && !missing && (
        <DropdownMenuItem onSelect={() => onRevealWorkspace(dir)}>
          <FolderOpen />
          <span>{t("action.reveal")}</span>
        </DropdownMenuItem>
      )}
      {!isDefault && (
        <DropdownMenuItem onSelect={() => requestFolderAvatarEditor(dir)}>
          <Smile />
          <span>{t("action.changeIcon")}</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        disabled={empty}
        onSelect={() => onArchiveWorkspaceChats(dir)}
      >
        <Archive />
        <span>{t("action.archiveChats")}</span>
      </DropdownMenuItem>
      {!isDefault && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => onRemoveWorkspace(dir)}
          >
            <X />
            <span>{t("action.remove")}</span>
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}

export interface WorkspaceActions {
  onRevealWorkspace: (dir: string) => void;
  onArchiveWorkspaceChats: (dir: string) => void;
  onRemoveWorkspace: (dir: string) => void;
}

/** The global "Pinned" section: a collapsible label (no folder actions) over
 *  the pinned chats, newest pin first. Rendered inside a <SidebarGroup> by the
 *  caller, and only when something is pinned. */
export function PinnedGroupView({
  items,
  collapsed,
  onToggleCollapse,
  expanded,
  onToggleExpanded,
  activeId,
  streamingIds,
  unreadCompletedIds,
  inputIds,
  archiveShortcut,
  onSelect,
  onArchive,
  onTogglePin,
  onHandToCetus,
  onRename,
}: {
  items: Conversation[];
  collapsed: boolean;
  onToggleCollapse: (dir: string) => void;
  expanded: boolean;
  onToggleExpanded: (dir: string) => void;
  activeId: string | null;
  streamingIds: Set<string>;
  unreadCompletedIds: Set<string>;
  inputIds: Set<string>;
  archiveShortcut: string;
  onSelect: (id: string) => void;
  onArchive: (c: Conversation) => void;
  onTogglePin: (c: Conversation) => void;
  onHandToCetus: (c: Conversation) => void;
  onRename: (c: Conversation, title: string) => void;
}) {
  const { t } = useTranslation("sidebar");
  return (
    <>
      <div className="group/project-row relative">
        <SidebarGroupLabel
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          onClick={() => onToggleCollapse(PINNED_GROUP_DIR)}
          onKeyDown={(e: ReactKeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggleCollapse(PINNED_GROUP_DIR);
            }
          }}
          className={cn("cursor-pointer select-none", ROW_ACCENT_CLASS)}
        >
          <HeaderGlyph>
            <Pin />
          </HeaderGlyph>
          <span className="truncate">{t("section.pinned")}</span>
          <FoldChevron collapsed={collapsed} />
        </SidebarGroupLabel>
        {collapsed && (
          <FoldedSummary
            items={items}
            streamingIds={streamingIds}
            unreadCompletedIds={unreadCompletedIds}
            inputIds={inputIds}
            yieldToActions={false}
          />
        )}
      </div>
      {!collapsed && (
        <SidebarMenu className={REVEAL_CLASS}>
          {visibleGroupItems(items, expanded).map((c) => (
            <ConversationRow
              key={c.id}
              conversation={c}
              active={c.id === activeId}
              streaming={streamingIds.has(c.id)}
              needsInput={inputIds.has(c.id)}
              unreadCompleted={unreadCompletedIds.has(c.id)}
              onSelect={onSelect}
              onArchive={onArchive}
              onTogglePin={onTogglePin}
              onHandToCetus={onHandToCetus}
              onRename={onRename}
              archiveShortcut={archiveShortcut}
              inPinnedGroup
            />
          ))}
          {items.length > WORKSPACE_VISIBLE_LIMIT && (
            <ShowMoreRow
              expanded={expanded}
              hiddenCount={items.length - WORKSPACE_VISIBLE_LIMIT}
              onToggle={() => onToggleExpanded(PINNED_GROUP_DIR)}
            />
          )}
        </SidebarMenu>
      )}
    </>
  );
}

interface WorkspaceGroupViewProps {
  group: { dir: string; items: Conversation[] };
  label: string;
  /** The standalone "Chat" section: chat icon instead of a folder, and no
   *  folder-ish actions (reveal / remove) — it shouldn't read as a folder. */
  isDefault?: boolean;
  /** A folder on another paired Mac: plain folder glyph, and only the
   *  archive action (reveal / remove / restyle are this Mac's business). */
  remote?: boolean;
  /** Drag-handle props (attributes + listeners) from useSortable. */
  handleProps?: Record<string, unknown>;
  collapsed: boolean;
  onToggleCollapse: (dir: string) => void;
  /** Whether the group's list shows past WORKSPACE_VISIBLE_LIMIT rows. */
  expanded: boolean;
  onToggleExpanded: (dir: string) => void;
  activeId: string | null;
  streamingIds: Set<string>;
  unreadCompletedIds: Set<string>;
  inputIds: Set<string>;
  archiveShortcut: string;
  /** No chats anywhere yet: the (empty) Chat section shows a getting-started
   *  card instead of the compact "No chats" line. */
  firstRun?: boolean;
  /** New-chat shortcut label, shown in the first-run card. */
  newChatShortcut?: string;
  onNew: (workspaceDir?: string) => void;
  onSelect: (id: string) => void;
  onArchive: (c: Conversation) => void;
  onTogglePin: (c: Conversation) => void;
  onHandToCetus: (c: Conversation) => void;
  onRename: (c: Conversation, title: string) => void;
  onRevealWorkspace: (dir: string) => void;
  onArchiveWorkspaceChats: (dir: string) => void;
  onRemoveWorkspace: (dir: string) => void;
}

/** The contents of one workspace group: a folder header (the drag handle), its
 *  hover actions, and the conversation rows. Rendered inside a <SidebarGroup> by
 *  the caller. */
export function WorkspaceGroupView({
  group,
  label,
  isDefault,
  remote,
  handleProps,
  collapsed,
  onToggleCollapse,
  expanded,
  onToggleExpanded,
  activeId,
  streamingIds,
  unreadCompletedIds,
  inputIds,
  archiveShortcut,
  firstRun,
  newChatShortcut,
  onNew,
  onSelect,
  onArchive,
  onTogglePin,
  onHandToCetus,
  onRename,
  onRevealWorkspace,
  onArchiveWorkspaceChats,
  onRemoveWorkspace,
}: WorkspaceGroupViewProps) {
  const { t } = useTranslation("sidebar");
  // Threads a chat in this group started sit indented under it.
  const startedBy = useCoordinatorStore((s) => s.registry.threads);
  const ids = useMemo(
    () => new Set(group.items.map((c) => c.id)),
    [group.items],
  );
  const missing = useMissingFolders().has(group.dir) && !isDefault && !remote;
  return (
    <>
      <div className="group/project-row relative">
        <SidebarGroupLabel
          {...handleProps}
          // The header is both the collapse toggle (click) and, for real
          // folders, the reorder handle (250ms hold — see the PointerSensor
          // activation constraint). The default section has no handleProps, so
          // it needs its own role/tabIndex to stay keyboard-toggleable.
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          onClick={() => onToggleCollapse(group.dir)}
          onKeyDown={(e: ReactKeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggleCollapse(group.dir);
            }
          }}
          className={cn(
            // Room for the hover actions (two 24px buttons; three with Locate).
            "cursor-pointer select-none",
            missing ? "pr-[84px]" : "pr-16",
            ROW_ACCENT_CLASS,
            handleProps && "touch-none active:cursor-grabbing",
          )}
        >
          {/* Folders lead with their avatar (click it to restyle), like the
              phone app; the Chat section keeps its plain chat glyph. */}
          {isDefault ? (
            <HeaderGlyph>
              <MessageSquare />
            </HeaderGlyph>
          ) : remote ? (
            <FolderAvatar dir={group.dir} name={label} className="mr-1.5" />
          ) : missing ? (
            <HeaderGlyph className="text-destructive">
              <FolderX />
            </HeaderGlyph>
          ) : (
            <FolderAvatar dir={group.dir} name={label} editable="click" />
          )}
          <span
            className={cn("truncate", missing && "text-muted-foreground")}
            title={missing ? t("folder.missing.tooltip", { dir: group.dir }) : undefined}
          >
            {label}
          </span>
          <FoldChevron collapsed={collapsed} />
        </SidebarGroupLabel>
        {collapsed && (
          <FoldedSummary
            items={group.items}
            streamingIds={streamingIds}
            unreadCompletedIds={unreadCompletedIds}
            inputIds={inputIds}
            // A missing folder keeps its Locate button pinned in this spot.
            className={missing ? "hidden" : undefined}
          />
        )}
        <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {missing && (
            <button
              type="button"
              onClick={() => onLocateFolder(group.dir)}
              className={cn(ROW_ACTION_CLASS, "opacity-100 text-destructive")}
            >
              <FolderSearch className="size-3.5" />
              <span className="sr-only">{t("action.locate")}</span>
            </button>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onNew(group.dir)}
                className={ROW_ACTION_CLASS}
              >
                <SquarePen className="size-3.5" />
                <span className="sr-only">
                  {t("action.newChatIn", { workspace: label })}
                </span>
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">
              {t("action.newChatIn", { workspace: label })}
            </TooltipContent>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={ROW_ACTION_CLASS}>
                <MoreHorizontal className="size-3.5" />
                <span className="sr-only">{t("action.more")}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              side="right"
              align="start"
              size="sm"
              className="w-44"
              onCloseAutoFocus={folderAvatarMenuCloseAutoFocus}
            >
              <WorkspaceMenuItems
                dir={group.dir}
                isDefault={!!isDefault || !!remote}
                empty={group.items.length === 0}
                onRevealWorkspace={onRevealWorkspace}
                onArchiveWorkspaceChats={onArchiveWorkspaceChats}
                onRemoveWorkspace={onRemoveWorkspace}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {!collapsed && (
        <SidebarMenu className={REVEAL_CLASS}>
          {group.items.length === 0 ? (
            <SidebarMenuItem>
              {isDefault && !remote && firstRun ? (
                // First run (or everything archived): a real call to action
                // instead of a bare grey line.
                <div className="mx-0.5 mt-0.5 flex flex-col items-start gap-2.5 rounded-lg border border-dashed border-sidebar-border px-3 py-3 text-xs leading-relaxed text-muted-foreground">
                  <p>
                    {t("chats.empty.prefix")}{" "}
                    {newChatShortcut && (
                      <Kbd className="mx-0.5 h-[18px] px-1.5">
                        {newChatShortcut}
                      </Kbd>
                    )}{" "}
                    {t("chats.empty.suffix")}
                  </p>
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    onClick={() => onNew(group.dir)}
                  >
                    <PlusCircle />
                    {t("new.chat")}
                  </Button>
                </div>
              ) : (
                <div className="py-1.5 pl-[30px] text-xs text-muted-foreground/80">
                  {t("chats.empty.group")}
                </div>
              )}
            </SidebarMenuItem>
          ) : (
            <>
              {visibleGroupItems(group.items, expanded).map((c) => (
                <ConversationRow
                  key={c.id}
                  conversation={c}
                  active={c.id === activeId}
                  streaming={streamingIds.has(c.id)}
                  needsInput={inputIds.has(c.id)}
                  unreadCompleted={unreadCompletedIds.has(c.id)}
                  onSelect={onSelect}
                  onArchive={onArchive}
                  onTogglePin={onTogglePin}
                  onHandToCetus={onHandToCetus}
                  onRename={onRename}
                  archiveShortcut={archiveShortcut}
                  nested={ids.has(startedBy[c.id])}
                />
              ))}
              {group.items.length > WORKSPACE_VISIBLE_LIMIT && (
                <ShowMoreRow
                  expanded={expanded}
                  hiddenCount={group.items.length - WORKSPACE_VISIBLE_LIMIT}
                  onToggle={() => onToggleExpanded(group.dir)}
                />
              )}
            </>
          )}
        </SidebarMenu>
      )}
    </>
  );
}

/** A workspace group wired into dnd-kit's sortable list: the whole group slides
 *  with a GPU transform while dragging, and the folder header is the handle. */
export function SortableWorkspaceGroup(
  props: Omit<WorkspaceGroupViewProps, "handleProps">,
) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    // Another Mac orders its own folders.
  } = useSortable({ id: props.group.dir, disabled: props.remote });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      // Hide the source while its ghost rides under the cursor in the overlay.
      className={cn(isDragging && "opacity-0")}
    >
      <SidebarGroup>
        <WorkspaceGroupView
          {...props}
          handleProps={{ ...attributes, ...listeners }}
        />
      </SidebarGroup>
    </div>
  );
}

/** A workspace row in the board view's filter list. The whole row doubles as a
 *  click-to-filter button and (when `handleProps` is supplied) a drag handle. */
export function WorkspaceFilterButton({
  label,
  activity,
  active,
  onSelect,
  handleProps,
  icon,
  hint,
  menu,
}: {
  label: string;
  /** Running / waiting / unread-done sessions; the row stays bare when quiet. */
  activity?: ActivityCounts;
  /** Shortcut that opens this row (⌘1…), shown in place of the badges while
   *  its modifier is held. */
  hint?: string;
  active: boolean;
  onSelect: () => void;
  handleProps?: Record<string, unknown>;
  /** Overrides the folder glyph — the pinned "Chat" row shows a chat icon. */
  icon?: ReactNode;
  /** The row's ⋯ menu; when present its trigger takes the badges' spot on
   *  hover (see WorkspaceFilterMenu). */
  menu?: ReactNode;
}) {
  // While the ⋯ trigger shows (hover / open menu / keyboard focus), the
  // badges and ⌘ hint step aside rather than sit underneath it.
  const yieldToMenu =
    menu &&
    "group-hover/menu-item:invisible group-has-[[data-state=open]]/menu-item:invisible group-has-[:focus-visible]/menu-item:invisible";
  return (
    <>
    <SidebarMenuButton
      {...handleProps}
      onClick={onSelect}
      isActive={active}
      className={cn(
        SIDEBAR_ROW_STATE_CLASS,
        // Same 12px glyph as the folder headers in the Chats list.
        "[&>svg]:!size-3",
        // The badges and ⌘ hint sit at the far right like the chat rows'
        // indicators and step aside while the ⋯ shows over that spot; only
        // then does the label need to clear the ⋯ slot. That padding has to
        // snap, not ease: the badges are in flow, so an animated pr-9 slides
        // them sideways (visibly so on mouse-out, when they reappear first).
        menu &&
          "transition-[width,height] group-hover/menu-item:pr-9 group-has-[[data-state=open]]/menu-item:pr-9 group-has-[:focus-visible]/menu-item:pr-9",
        handleProps && "touch-none select-none active:cursor-grabbing",
      )}
    >
      {icon ?? <Folder />}
      <span className="truncate">{label}</span>
      {hint ? (
        // Same badge as the chat rows' ⌘1… hints.
        <Kbd
          className={cn(
            "ml-auto h-[18px] border-border bg-background px-1.5 text-foreground/80 shadow-xs",
            yieldToMenu,
          )}
        >
          {hint}
        </Kbd>
      ) : (
        <ActivityBadges
          counts={activity}
          className={cn(
            "ml-auto",
            "text-muted-foreground",
            yieldToMenu,
          )}
        />
      )}
    </SidebarMenuButton>
    {menu}
    </>
  );
}

/** The ⋯ menu on a Kanban / Threads filter row: the same folder actions the
 *  Chats list's folder headers offer, revealed on hover. Lives beside (not
 *  inside) the row button, so pressing it never starts a reorder drag. */
export function WorkspaceFilterMenu(
  props: WorkspaceActions & { dir: string; isDefault: boolean; empty: boolean },
) {
  const { t } = useTranslation("sidebar");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* A real 24px target with its own hover fill, inset like the Chats
            list's folder actions, so it reads as a button and not as part of
            the row. */}
        <button
          type="button"
          className="fade-layer absolute right-2 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-hidden transition-opacity hover:bg-sidebar-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring group-hover/menu-item:opacity-100 data-[state=open]:bg-sidebar-foreground/10 data-[state=open]:text-foreground data-[state=open]:opacity-100"
        >
          <MoreHorizontal className="size-3.5" />
          <span className="sr-only">{t("action.more")}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
              side="right"
              align="start"
              size="sm"
              className="w-44"
              onCloseAutoFocus={folderAvatarMenuCloseAutoFocus}
            >
        <WorkspaceMenuItems {...props} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A board-view filter row wired into dnd-kit's sortable list. A 250ms hold
 *  starts a drag; a plain click still filters. */
export function SortableWorkspaceFilterRow({
  dir,
  label,
  activity,
  active,
  onSelect,
  hint,
  menu,
  remote,
}: {
  dir: string;
  label: string;
  activity?: ActivityCounts;
  active: boolean;
  onSelect: () => void;
  hint?: string;
  menu?: ReactNode;
  /** On another Mac: fixed place, plain folder icon, no menu. */
  remote?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: dir, disabled: remote });
  return (
    <SidebarMenuItem
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && "opacity-0")}
    >
      <WorkspaceFilterButton
        label={label}
        icon={<FolderAvatar dir={dir} name={label} editable={remote ? undefined : "anchor"} />}
        activity={activity}
        hint={hint}
        active={active}
        onSelect={onSelect}
        handleProps={{ ...attributes, ...listeners }}
        menu={remote ? undefined : menu}
      />
    </SidebarMenuItem>
  );
}

/** The folder header that floats under the cursor while dragging (rendered in
 *  dnd-kit's DragOverlay, so it tracks the pointer at 60fps). */
export function WorkspaceDragGhost({ dir, label }: { dir: string; label: string }) {
  return (
    <div className="flex h-7.5 cursor-grabbing items-center rounded-md bg-sidebar px-2 text-xs font-medium text-sidebar-accent-foreground shadow-lg ring-1 ring-sidebar-border">
      <FolderAvatar dir={dir} name={label} className="mr-1.5" />
      <span className="truncate">{label}</span>
    </div>
  );
}
