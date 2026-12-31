"use client";

import {
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  FileText,
  Folder,
  Globe,
  MessageCircle,
  PanelRight,
  Plus,
  Terminal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import {
  BrowserView,
  createBrowserViewState,
  type BrowserViewState,
} from "@/components/browser/browser-view";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { shortcutChips, useKeyboardShortcuts } from "@/lib/keyboard-shortcuts";
import { SideChatTitle } from "@/components/chat/side-chat-title";
import { TerminalPanel } from "./terminal-panel";
import { FilesPanel } from "./files-panel";
import { EmptyState } from "./empty-state";
import type { WorkspaceFileEntry } from "@/lib/types";

export type WorkspaceTabKind = "files" | "terminal" | "browser" | "file" | "side-chat";

export type WorkspaceLayout = "side" | "bottom";

export interface TerminalRunRequest {
  id: string;
  command: string;
  autoRun?: boolean;
}

export type TerminalViewState = Record<string, never>;

export function createTerminalViewState(): TerminalViewState {
  return {};
}

export interface WorkspaceTab {
  id: string;
  kind: WorkspaceTabKind;
  title: string;
  terminalFocusRequest?: string;
  terminalRunRequest?: TerminalRunRequest;
  terminalState?: TerminalViewState;
  browserState?: BrowserViewState;
  /** `file` tabs: the opened entry, and whether it lives on a remote host. */
  file?: WorkspaceFileEntry;
  fileRemote?: boolean;
  /** `side-chat` tabs: the side chat shown; null until its first message. */
  sideChatId?: string | null;
}

/** Matches the panel's `min-h-56` (14rem) floor. */
const BOTTOM_PANEL_MIN_HEIGHT = 224;

const BOTTOM_PANEL_HEIGHT_KEY = "cetus:workspace-bottom-height";

function loadBottomPanelHeight(): number | null {
  if (typeof window === "undefined") return null;
  const raw = Number(window.localStorage.getItem(BOTTOM_PANEL_HEIGHT_KEY));
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
}

function maxBottomPanelHeight(): number {
  return Math.max(
    BOTTOM_PANEL_MIN_HEIGHT,
    Math.round(window.innerHeight * 0.8),
  );
}

interface Props {
  tabs: WorkspaceTab[];
  activeId: string | null;
  workspaceDir: string | null;
  defaultWorkspace: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onClosePanel: () => void;
  onNewTab: (kind: WorkspaceTabKind) => void;
  layout: WorkspaceLayout;
  onUpdateTerminalTab: (id: string, state: TerminalViewState) => void;
  onUpdateBrowserTab: (id: string, state: BrowserViewState) => void;
  onAnnotate: (message: string) => Promise<void>;
  onOpenTerminalCommand?: (command: string) => void;
  /** Set for the side dock: files open as tabs in the main area, so the
   * Files tab shows only the tree. */
  onOpenFile?: (entry: WorkspaceFileEntry, isRemote: boolean) => void;
  /** Draws a side chat tab. Omit where there is no chat to ask about. */
  renderSideChat?: (tab: WorkspaceTab) => ReactNode;
  motionState?: "open" | "closed";
  hidden?: boolean;
}

export function WorkspacePanel({
  tabs,
  activeId,
  workspaceDir,
  defaultWorkspace,
  onSelect,
  onClose,
  onClosePanel,
  onNewTab,
  layout,
  onUpdateTerminalTab,
  onUpdateBrowserTab,
  onAnnotate,
  onOpenTerminalCommand,
  onOpenFile,
  renderSideChat,
  motionState,
  hidden,
}: Props) {
  const { t } = useTranslation("chat");
  const shortcuts = useKeyboardShortcuts();
  const active = tabs.find((t) => t.id === activeId) ?? tabs[0] ?? null;
  const cwd = workspaceDir || defaultWorkspace;
  const treeOnly =
    layout === "side" && !!onOpenFile && active?.kind === "files";
  const [newTabMenuOpen, setNewTabMenuOpen] = useState(false);
  const newTabMenuCloseTimerRef = useRef<number | null>(null);
  const panelRef = useRef<HTMLElement>(null);
  const [bottomHeight, setBottomHeight] = useState<number | null>(
    loadBottomPanelHeight,
  );
  const [resizing, setResizing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (motionState !== "open") {
      setExpanded(false);
      return;
    }
    // Give a newly mounted dock a collapsed frame before expanding it.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setExpanded(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [motionState]);
  const resizeDragRef = useRef<{
    pointerId: number;
    panelBottom: number;
    maxHeight: number;
    height: number;
  } | null>(null);

  function onResizeHandlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || !panelRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    resizeDragRef.current = {
      pointerId: e.pointerId,
      panelBottom: panelRef.current.getBoundingClientRect().bottom,
      maxHeight: maxBottomPanelHeight(),
      height: panelRef.current.getBoundingClientRect().height,
    };
    setResizing(true);
  }

  function onResizeHandlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const next = Math.min(
      drag.maxHeight,
      Math.max(
        BOTTOM_PANEL_MIN_HEIGHT,
        Math.round(drag.panelBottom - e.clientY),
      ),
    );
    drag.height = next;
    setBottomHeight(next);
  }

  function onResizeHandlePointerEnd(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = resizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    resizeDragRef.current = null;
    setResizing(false);
    window.localStorage.setItem(BOTTOM_PANEL_HEIGHT_KEY, String(drag.height));
  }

  function resetBottomHeight() {
    resizeDragRef.current = null;
    setResizing(false);
    setBottomHeight(null);
    window.localStorage.removeItem(BOTTOM_PANEL_HEIGHT_KEY);
  }

  function clearNewTabMenuCloseTimer() {
    if (newTabMenuCloseTimerRef.current == null) return;
    window.clearTimeout(newTabMenuCloseTimerRef.current);
    newTabMenuCloseTimerRef.current = null;
  }

  function openNewTabMenu() {
    clearNewTabMenuCloseTimer();
    setNewTabMenuOpen(true);
  }

  function scheduleCloseNewTabMenu() {
    clearNewTabMenuCloseTimer();
    newTabMenuCloseTimerRef.current = window.setTimeout(() => {
      setNewTabMenuOpen(false);
      newTabMenuCloseTimerRef.current = null;
    }, 120);
  }

  function createTab(kind: WorkspaceTabKind) {
    clearNewTabMenuCloseTimer();
    onNewTab(kind);
    setNewTabMenuOpen(false);
  }

  useEffect(() => () => clearNewTabMenuCloseTimer(), []);

  return (
    <aside
      ref={panelRef}
      style={
        layout === "bottom" && bottomHeight != null
          ? { height: bottomHeight }
          : treeOnly && expanded
            ? // Files open as main-area tabs, so the tree alone needs far
              // less room than the old tree + preview split.
              { width: "min(40%, 18rem)" }
            : undefined
      }
      className={cn(
        "flex flex-col bg-background",
        hidden && (layout === "side" ? "invisible" : "hidden"),
        layout === "side"
          ? "workspace-side-panel panel-motion h-full shrink-0 overflow-hidden border-border"
          : "relative h-[32vh] max-h-[80vh] min-h-56 w-full border-t border-border",
        layout === "bottom" &&
          motionState === "open" &&
          "animate-in fade-in-0 slide-in-from-bottom-6 panel-animation",
        layout === "bottom" &&
          motionState === "closed" &&
          "animate-out fade-out-0 slide-out-to-bottom-4 panel-animation",
      )}
      data-testid="workspace-panel"
      data-layout={layout}
      data-expanded={expanded}
      inert={motionState === "closed"}
      data-state={motionState}
    >
      {layout === "bottom" && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t("workspacePanel.resize")}
          data-testid="workspace-resize-handle"
          data-resizing={resizing ? "true" : "false"}
          className="group/resize absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none select-none"
          onPointerDown={onResizeHandlePointerDown}
          onPointerMove={onResizeHandlePointerMove}
          onPointerUp={onResizeHandlePointerEnd}
          onPointerCancel={onResizeHandlePointerEnd}
          onDoubleClick={resetBottomHeight}
        >
          <div
            className={cn(
              "absolute inset-x-0 top-1 h-0.5 transition-colors group-hover/resize:bg-primary/40",
              resizing && "bg-primary/60",
            )}
          />
        </div>
      )}
      <div className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <div className="min-w-0 overflow-x-auto">
            <div className="flex min-w-max items-center gap-1">
              {tabs.map((tab) => (
                <div
                  key={tab.id}
                  data-testid={`workspace-tab-${tab.kind}`}
                  data-active={tab.id === active?.id ? "true" : "false"}
                  className={cn(
                    "group/tab relative inline-flex h-7 max-w-40 items-center rounded-md border text-xs transition-colors motion-reduce:transition-none",
                    // Active tab: a raised keycap (2px lip), the same cap the
                    // SegmentedControl uses for its selected option.
                    tab.id === active?.id
                      ? "tactile border-border bg-background font-medium text-foreground [--lip-sink:1px] [--lip:2px] dark:bg-accent"
                      : "border-transparent text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                  )}
                  title={tab.title}
                >
                  <button
                    type="button"
                    onClick={() => onSelect(tab.id)}
                    className="inline-flex min-w-0 flex-1 items-center gap-1.5 px-2"
                  >
                    <TabIcon kind={tab.kind} />
                    <span className="truncate">
                      {tab.kind === "side-chat" ? (
                        <SideChatTitle id={tab.sideChatId ?? null} />
                      ) : (
                        tab.title
                      )}
                    </span>
                  </button>
                  {/* Hover/focus-revealed (always on the active tab); the slot
                      stays reserved so titles never shift. */}
                  <button
                    type="button"
                    className="mr-1 grid size-4 shrink-0 place-items-center rounded-sm text-muted-foreground opacity-0 transition-opacity group-hover/tab:opacity-100 group-data-[active=true]/tab:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 motion-reduce:transition-none"
                    onClick={(e) => {
                      e.stopPropagation();
                      onClose(tab.id);
                    }}
                    aria-label={t("workspacePanel.closeTab", {
                      title: tab.title,
                    })}
                  >
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div
            className="relative shrink-0"
            onPointerEnter={openNewTabMenu}
            onPointerLeave={scheduleCloseNewTabMenu}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) {
                setNewTabMenuOpen(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") setNewTabMenuOpen(false);
            }}
          >
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              title={t("workspacePanel.newTerminal")}
              aria-label={t("workspacePanel.newTerminal")}
              data-testid="workspace-new-tab"
              onFocus={openNewTabMenu}
              onClick={openNewTabMenu}
            >
              <Plus className="size-3.5" />
            </Button>
            {newTabMenuOpen && (
              <div className="absolute top-full left-0 z-50 mt-1 w-44 origin-top-left rounded-lg surface-floating p-1 duration-150 ease-out-quart animate-in fade-in-0 zoom-in-97 slide-in-from-top-1">
                <NewTabMenuItem
                  icon={<Terminal className="size-3.5 text-muted-foreground" />}
                  label={t("workspacePanel.terminal")}
                  shortcut={shortcuts.toggleTerminal}
                  onSelect={() => createTab("terminal")}
                  data-testid="workspace-new-terminal"
                />
                <NewTabMenuItem
                  icon={<Globe className="size-3.5 text-muted-foreground" />}
                  label={t("workspacePanel.browser")}
                  shortcut={shortcuts.openBrowserTab}
                  onSelect={() => createTab("browser")}
                  data-testid="workspace-new-browser"
                />
                <NewTabMenuItem
                  icon={<Folder className="size-3.5 text-muted-foreground" />}
                  label={t("workspacePanel.files")}
                  shortcut={shortcuts.openFilesTab}
                  onSelect={() => createTab("files")}
                  data-testid="workspace-new-files"
                />
                {renderSideChat && (
                  <NewTabMenuItem
                    icon={
                      <MessageCircle className="size-3.5 text-muted-foreground" />
                    }
                    label={t("sideChat.title")}
                    onSelect={() => createTab("side-chat")}
                    data-testid="workspace-new-side-chat"
                  />
                )}
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            title={t("workspacePanel.hide")}
            aria-label={t("workspacePanel.hide")}
            data-testid="workspace-hide-panel"
            onClick={onClosePanel}
          >
            <X className="size-3.5" />
          </Button>
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        {/* Keep every Terminal tab mounted while this workspace is alive. The
            PTY continues in Rust either way; retaining xterm here also keeps
            its screen/scrollback exact while the user switches tabs. */}
        {tabs
          .filter((tab) => tab.kind === "terminal")
          .map((tab) => {
            const visible = tab.id === active?.id;
            return (
              <div
                key={tab.id}
                className={cn("absolute inset-0", !visible && "hidden")}
              >
                <TerminalPanel
                  sessionId={tab.id}
                  workspaceDir={cwd}
                  visible={visible && !hidden && motionState !== "closed"}
                  runRequest={tab.terminalRunRequest}
                  focusRequest={tab.terminalFocusRequest}
                />
              </div>
            );
          })}
        {!active ? (
          <EmptyPanel onNewTab={onNewTab} sideChat={!!renderSideChat} />
        ) : active.kind === "files" ? (
          <FilesPanel
            workspaceDir={cwd}
            onOpenTerminalCommand={onOpenTerminalCommand}
            onOpenFile={onOpenFile}
          />
        ) : active.kind === "browser" ? (
          <BrowserView
            key={active.id}
            state={active.browserState ?? createBrowserViewState()}
            onStateChange={(state) => onUpdateBrowserTab(active.id, state)}
            onAnnotate={onAnnotate}
            visible={!hidden && motionState !== "closed"}
          />
        ) : active.kind === "side-chat" ? (
          <div key={active.id} className="h-full">
            {renderSideChat?.(active)}
          </div>
        ) : null}
      </div>
    </aside>
  );
}

function NewTabMenuItem({
  icon,
  label,
  shortcut,
  onSelect,
  ...props
}: {
  icon: ReactNode;
  label: string;
  shortcut?: string;
  onSelect: () => void;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground"
      onClick={onSelect}
      {...props}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {shortcut && (
        <span className="flex shrink-0 items-center gap-0.5">
          {shortcutChips(shortcut).map((chip, i) => (
            <Kbd key={i} className="h-4 min-w-4 rounded-[4px] px-0.5">
              {chip}
            </Kbd>
          ))}
        </span>
      )}
    </button>
  );
}

export function TabIcon({ kind }: { kind: WorkspaceTabKind }) {
  if (kind === "files") return <Folder className="size-3.5" />;
  if (kind === "file") return <FileText className="size-3.5" />;
  if (kind === "terminal") return <Terminal className="size-3.5" />;
  if (kind === "side-chat") return <MessageCircle className="size-3.5" />;
  return <Globe className="size-3.5" />;
}

function EmptyPanel({
  onNewTab,
  sideChat,
}: {
  onNewTab: (kind: WorkspaceTabKind) => void;
  sideChat: boolean;
}) {
  const { t } = useTranslation("chat");
  return (
    <div className="grid h-full place-items-center overflow-y-auto">
      <EmptyState icon={<PanelRight />} title={t("workspacePanel.newTab")}>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onNewTab("files")}
        >
          <Folder className="size-3.5" />
          {t("workspacePanel.files")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onNewTab("terminal")}
        >
          <Terminal className="size-3.5" />
          {t("workspacePanel.terminal")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onNewTab("browser")}
        >
          <Globe className="size-3.5" />
          {t("workspacePanel.browser")}
        </Button>
        {sideChat && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onNewTab("side-chat")}
          >
            <MessageCircle className="size-3.5" />
            {t("sideChat.title")}
          </Button>
        )}
      </EmptyState>
    </div>
  );
}
