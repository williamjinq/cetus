"use client";
import { useEffect, useMemo, useState, type UIEvent } from "react";
import {
  Archive,
  BrainCircuit,
  Check,
  Clock,
  CornerDownLeft,
  Flame,
  Gauge,
  LayoutGrid,
  MessageSquare,
  MessagesSquare,
  Monitor,
  Plus,
  SearchX,
  Settings,
} from "lucide-react";
import { RsiIcon } from "@/components/owners/rsi-icon";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Spinner } from "@/components/ui/spinner";
import { useTranslation } from "@/lib/i18n";
import { workspaceName as shortenWorkspace } from "@/lib/paths";
import { loadCachedMessages, useChatStore } from "@/lib/chat-store";
import { shortcutChips, useKeyboardShortcuts } from "@/lib/keyboard-shortcuts";
import {
  buildSnippet,
  extractConversationText,
  formatRelativeTime,
  highlightRanges,
  scoreConversation,
  tokenize,
  type MatchRange,
} from "@/lib/conversation-search";
import type { SidebarView } from "@/components/sidebar/view-toggle";
import type { Conversation, ModelChoice, ReasoningLevel } from "@/lib/types";
import { api, type ConversationSearchHit, type Screenshot } from "@/lib/api";
import { convertFileSrc } from "@/lib/host/core";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversations: Conversation[];
  activeId: string | null;
  modelChoice: ModelChoice;
  onSelectConversation: (id: string) => void;
  /** An archived hit was chosen: restore it and open it. */
  onSelectArchivedConversation: (conv: Conversation) => void;
  onNewTask: () => void;
  onModelChange: (next: ModelChoice) => void;
  onOpenSettings: () => void;
  onOpenScreenHistory: (query?: string, frame?: Screenshot) => void;
  onViewChange: (v: SidebarView) => void;
}

const REASONING: {
  level: ReasoningLevel;
  labelKey: string;
  hintKey: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { level: "off", labelKey: "reasoning.quick.label", hintKey: "reasoning.quick.hint", icon: Gauge },
  { level: "high", labelKey: "reasoning.think.label", hintKey: "reasoning.think.hint", icon: BrainCircuit },
  { level: "max", labelKey: "reasoning.max.label", hintKey: "reasoning.max.hint", icon: Flame },
];

// Cross-invocation content index. The palette is lazy-mounted (page.tsx renders
// it only while open), so a component-state cache would die on every close.
// Keep it at module scope and rebuild only the entries whose signature changed,
// so reopening doesn't re-read + re-lowercase every conversation's message blob
// from IndexedDB. Live (in-store) conversations are always rebuilt so a streamed
// reply is never searched stale.
const contentIndexCache = new Map<
  string,
  { sig: string; raw: string; lower: string }
>();

/** Wrap matched ranges of `text` in subtle <mark>s. Ranges are pre-merged and
 *  sorted by the search helpers. */
function Highlight({ text, ranges }: { text: string; ranges: MatchRange[] }) {
  if (!ranges.length) return <>{text}</>;
  const nodes: React.ReactNode[] = [];
  let i = 0;
  for (let k = 0; k < ranges.length; k++) {
    const r = ranges[k];
    if (r.start > i) nodes.push(text.slice(i, r.start));
    nodes.push(
      <mark
        key={k}
        className="rounded-[3px] bg-foreground/20 px-px font-medium text-foreground"
      >
        {text.slice(r.start, r.end)}
      </mark>,
    );
    i = r.end;
  }
  if (i < text.length) nodes.push(text.slice(i));
  return <>{nodes}</>;
}

// Linear-density rows (13px, 8px radius, muted icons). Keyboard cursor: flat
// --accent is ~6% ink on the popover and nearly invisible in light mode, so
// the selected row gets a stronger fill and its icon steps up to full ink.
// No per-row lip/edge: a tactile cap on every row is too heavy.
const ITEM =
  "min-h-8 gap-2.5 rounded-md px-2 py-1.5 text-[13px] [&_svg]:text-muted-foreground data-[selected=true]:bg-foreground/[0.07] data-[selected=true]:text-foreground dark:data-[selected=true]:bg-foreground/[0.10] data-[selected=true]:[&_svg]:text-foreground";

// One keycap style for row hints and the footer legend: Kbd's default soft
// fill + inset bottom lip (the tactile key-cap), just a touch larger.
// Linear section labels: 11px muted, no letter-spacing.
const GROUP = "[&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:tracking-normal";

const KEYCAP = "h-5 min-w-5 rounded-[5px] px-1 text-[11px]";

/** A shortcut rendered as one keycap per key (⌘ ⇧ N), right-aligned. */
function ShortcutKeys({ accelerator }: { accelerator: string }) {
  const chips = shortcutChips(accelerator);
  if (!chips.length) return null;
  return (
    <span className="ml-auto flex shrink-0 items-center gap-0.5">
      {chips.map((c, i) => (
        <Kbd key={i} className={KEYCAP}>
          {c}
        </Kbd>
      ))}
    </span>
  );
}

/** Leading icon cell for two-line rows: centred on the first text line. */
function RowIcon({ children }: { children: React.ReactNode }) {
  return <span className="flex h-5 shrink-0 items-center">{children}</span>;
}

/** Every token must be a substring of the haystack (AND semantics). */
function commandMatches(haystack: string, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const h = haystack.toLowerCase();
  return tokens.every((t) => h.includes(t));
}

/**
 * ⌘K palette. We drive cmdk with `shouldFilter={false}` and do our own
 * matching so conversations can be searched by *content* (not just title) with
 * highlighted snippets, while commands stay a simple substring match. Hybrid
 * search reads message text from the IndexedDB cache (every conversation this
 * client has opened); titles are always searchable.
 */
export function CommandPalette({
  open,
  onOpenChange,
  conversations,
  activeId,
  modelChoice,
  onSelectConversation,
  onSelectArchivedConversation,
  onNewTask,
  onModelChange,
  onOpenSettings,
  onOpenScreenHistory,
  onViewChange,
}: Props) {
  const { t } = useTranslation("commandPalette");
  const shortcuts = useKeyboardShortcuts();
  const [query, setQuery] = useState("");
  // convId -> flattened searchable text + a cached lowercased copy (so we don't
  // re-lowercase an 8k blob on every keystroke).
  const [index, setIndex] = useState<Map<string, { raw: string; lower: string }>>(
    () => new Map(),
  );
  const [indexing, setIndexing] = useState(true);
  // Archived hits come from the backend FTS index (search_index.rs): archived
  // rows aren't in the sidebar list and their IDB render cache is pruned on
  // launch, so the client-side index can't see them. Searched on demand like
  // screen history; never shown for an empty query.
  const [archivedHits, setArchivedHits] = useState<ConversationSearchHit[]>([]);
  // Screen-context (OCR) hits for the current query — searched on demand.
  const [screenHits, setScreenHits] = useState<Screenshot[]>([]);
  // Fade the list's top edge once it has scrolled, so rows slide under the
  // input instead of being cut by a hard line.
  const [scrolled, setScrolled] = useState(false);
  const onListScroll = (e: UIEvent<HTMLDivElement>) => {
    const next = e.currentTarget.scrollTop > 0;
    if (next !== scrolled) setScrolled(next);
  };

  // Build the content index on open. The palette is lazy-mounted (page.tsx
  // renders it only while open), so this runs once per invocation. Prefer the
  // live store snapshot when present — it holds the freshest messages for the
  // active/streamed conversation, which the IDB cache only catches once a turn
  // settles — and fall back to the IDB cache for everything else.
  useEffect(() => {
    let cancelled = false;
    setIndexing(true);
    (async () => {
      const live = useChatStore.getState().chats;
      const entries = await Promise.all(
        conversations.map(async (c) => {
          try {
            const liveMsgs = live[c.id]?.messages;
            const isLive = !!(liveMsgs && liveMsgs.length);
            // updatedAt covers settled changes; the live length covers a conv
            // being extended this session. Cache only cold (IDB-backed) convs —
            // live ones are few and rebuilt each open so search stays fresh.
            const sig = `${c.updatedAt}:${liveMsgs?.length ?? 0}`;
            const hit = contentIndexCache.get(c.id);
            if (!isLive && hit && hit.sig === sig) {
              return [c.id, hit] as const;
            }
            const msgs = isLive ? liveMsgs! : await loadCachedMessages(c.id);
            if (!msgs || msgs.length === 0) return null;
            const raw = extractConversationText(msgs);
            if (!raw) return null;
            const entry = { sig, raw, lower: raw.toLowerCase() };
            contentIndexCache.set(c.id, entry);
            return [c.id, entry] as const;
          } catch {
            return null;
          }
        }),
      );
      if (cancelled) return;
      const map = new Map<string, { raw: string; lower: string }>();
      for (const e of entries) if (e) map.set(e[0], { raw: e[1].raw, lower: e[1].lower });
      setIndex(map);
      setIndexing(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [conversations]);

  const q = query.trim();
  const tokens = useMemo(() => tokenize(q), [q]);

  // Surface captured screen frames by keyword (OCR text + app), not just the
  // "Open screen history" action. Debounced; cleared on an empty query.
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(
      () => {
        const req = q
          ? api.searchScreenshots(q, undefined, 6)
          : api.recentScreenshots(6);
        req
          .then((r) => {
            if (!cancelled) setScreenHits(r);
          })
          .catch(() => {
            if (!cancelled) setScreenHits([]);
          });
      },
      q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q]);

  const actions = useMemo(
    () => [
      { id: "new", label: t("action.newTask.label"), keywords: t("action.newTask.keywords"), shortcut: shortcuts.newChat, icon: Plus, run: onNewTask },
      { id: "chats", label: t("action.switchChats.label"), keywords: t("action.switchChats.keywords"), icon: MessageSquare, run: () => onViewChange("chat") },
      { id: "board", label: t("action.switchBoard.label"), keywords: t("action.switchBoard.keywords"), icon: LayoutGrid, run: () => onViewChange("board") },
      { id: "threads", label: t("action.switchThreads.label"), keywords: t("action.switchThreads.keywords"), icon: MessagesSquare, run: () => onViewChange("threads") },
      { id: "automations", label: t("action.switchAutomations.label"), keywords: t("action.switchAutomations.keywords"), shortcut: shortcuts.openAutomations, icon: Clock, run: () => onViewChange("automations") },
      { id: "owners", label: t("action.switchOwners.label"), keywords: t("action.switchOwners.keywords"), shortcut: shortcuts.openOwners, icon: RsiIcon, run: () => onViewChange("owners") },
      { id: "settings", label: t("action.openSettings.label"), keywords: t("action.openSettings.keywords"), shortcut: shortcuts.openSettings, icon: Settings, run: onOpenSettings },
      { id: "screen-history", label: t("action.screenHistory.label"), keywords: t("action.screenHistory.keywords"), shortcut: "", icon: Monitor, run: () => onOpenScreenHistory() },
    ],
    [t, shortcuts, onNewTask, onOpenSettings, onOpenScreenHistory, onViewChange],
  );

  const shownActions = useMemo(
    () => actions.filter((a) => commandMatches(`${a.label} ${a.keywords}`, tokens)),
    [actions, tokens],
  );
  const shownReasoning = useMemo(
    () =>
      REASONING.filter((r) =>
        commandMatches(`${t(r.labelKey)} ${t(r.hintKey)} ${t("reasoning.keywords")}`, tokens),
      ),
    [t, tokens],
  );

  const convResults = useMemo(() => {
    if (!tokens.length) {
      return [...conversations]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 7)
        .map((conv) => ({ conv, titleRanges: [] as MatchRange[], snippet: null as ReturnType<typeof buildSnippet> }));
    }
    const scored: { conv: Conversation; score: number; raw: string }[] = [];
    for (const conv of conversations) {
      const entry = index.get(conv.id);
      const score = scoreConversation(conv.title || t("untitled"), entry?.lower ?? "", tokens);
      if (score == null) continue;
      scored.push({ conv, score, raw: entry?.raw ?? "" });
    }
    scored.sort((a, b) => b.score - a.score || b.conv.updatedAt - a.conv.updatedAt);
    return scored.slice(0, 12).map(({ conv, raw }) => ({
      conv,
      titleRanges: highlightRanges(conv.title || t("untitled"), tokens),
      snippet: buildSnippet(raw, tokens),
    }));
  }, [t, tokens, conversations, index]);

  // Archived hits sit in their own group below the active ones so a stale
  // thread never outranks live work. Debounced backend query, empty on an
  // empty query.
  useEffect(() => {
    if (!q) {
      setArchivedHits([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .searchConversations(q, true, 6)
        .then((hits) => {
          if (!cancelled) setArchivedHits(hits);
        })
        .catch(() => {
          if (!cancelled) setArchivedHits([]);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  const archivedResults = useMemo(
    () =>
      archivedHits.map(({ conversation: conv, snippet }) => ({
        conv,
        titleRanges: highlightRanges(conv.title || t("untitled"), tokens),
        snippet: snippet
          ? { text: snippet, ranges: highlightRanges(snippet, tokens) }
          : null,
      })),
    [t, tokens, archivedHits],
  );

  const total =
    shownActions.length +
    shownReasoning.length +
    convResults.length +
    archivedResults.length +
    screenHits.length;
  const hasCommands =
    shownActions.length > 0 || shownReasoning.length > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Frosted surface: one backdrop-filter on a single fixed overlay is
          cheap and keeps the content behind faintly legible. Opaque when blur
          is unsupported or the user prefers reduced transparency. */}
      <DialogContent
        showCloseButton={false}
        className="top-[12vh] translate-y-0 gap-0 overflow-hidden rounded-xl bg-popover/80 p-0 glass-backdrop supports-[not(backdrop-filter:blur(1px))]:bg-popover sm:max-w-[40rem] [@media(prefers-reduced-transparency:reduce)]:bg-popover"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{t("srTitle")}</DialogTitle>
          <DialogDescription>{t("srDescription")}</DialogDescription>
        </DialogHeader>

        <Command shouldFilter={false} loop className="rounded-none bg-transparent">
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={t("searchPlaceholder")}
          />
          {/* Height follows cmdk's measured --cmdk-list-height so filtering
              glides instead of snapping; padding lives on the sizer so the
              measurement includes it. */}
          <CommandList
            onScroll={onListScroll}
            data-scrolled={scrolled || undefined}
            className="h-[min(var(--cmdk-list-height),60vh,26rem)] max-h-none p-0 transition-[height] duration-150 ease-out [scrollbar-gutter:stable] motion-reduce:transition-none data-[scrolled]:[mask-image:linear-gradient(to_bottom,transparent,black_12px)] [&_[cmdk-list-sizer]]:flow-root [&_[cmdk-list-sizer]]:p-2"
          >
            {total === 0 ? (
              q && indexing ? (
                <div
                  role="status"
                  className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"
                >
                  <Spinner className="size-3.5" />
                  {t("searching")}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2 py-12 text-center">
                  <SearchX className="size-5 text-muted-foreground/60" aria-hidden />
                  <p className="text-sm text-muted-foreground">
                    {q ? t("noResultsFor", { query: q }) : t("noResults")}
                  </p>
                </div>
              )
            ) : (
              <>
                {convResults.length > 0 && (
                  <CommandGroup
                    className={GROUP}
                    heading={
                      q ? (
                        indexing ? (
                          <span className="flex items-center gap-1.5">
                            <Spinner className="size-3" />
                            {t("group.conversationsIndexing")}
                          </span>
                        ) : (
                          t("group.conversationsCount", { count: convResults.length })
                        )
                      ) : (
                        t("group.recent")
                      )
                    }
                  >
                    {convResults.map(({ conv, titleRanges, snippet }) => (
                      <CommandItem
                        key={conv.id}
                        value={`conv-${conv.id}`}
                        onSelect={() => onSelectConversation(conv.id)}
                        className={`${ITEM} items-start`}
                      >
                        <RowIcon>
                          <MessageSquare className="size-4" />
                        </RowIcon>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate font-medium">
                              <Highlight text={conv.title || t("untitled")} ranges={titleRanges} />
                            </span>
                            {activeId === conv.id && (
                              <span
                                className="size-1.5 shrink-0 rounded-full bg-foreground/40"
                                aria-hidden
                              />
                            )}
                            <span className="min-w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground/70">
                              {formatRelativeTime(conv.updatedAt)}
                            </span>
                          </div>
                          {snippet ? (
                            <span className="truncate text-xs text-muted-foreground">
                              <Highlight text={snippet.text} ranges={snippet.ranges} />
                            </span>
                          ) : (
                            <span className="truncate text-xs text-muted-foreground/60">
                              {shortenWorkspace(conv.workspaceDir)}
                            </span>
                          )}
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}

                {archivedResults.length > 0 && (
                  <CommandGroup
                    className={GROUP}
                    heading={t("group.archivedCount", { count: archivedResults.length })}
                  >
                    {archivedResults.map(({ conv, titleRanges, snippet }) => (
                      <CommandItem
                        key={`archived-${conv.id}`}
                        value={`archived-${conv.id}`}
                        onSelect={() => onSelectArchivedConversation(conv)}
                        className={`${ITEM} items-start`}
                      >
                        <RowIcon>
                          <Archive className="size-4 opacity-70" />
                        </RowIcon>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate font-medium text-foreground/80">
                              <Highlight text={conv.title || t("untitled")} ranges={titleRanges} />
                            </span>
                            <span className="min-w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground/70">
                              {formatRelativeTime(conv.archivedAt ?? conv.updatedAt)}
                            </span>
                          </div>
                          <span className="truncate text-xs text-muted-foreground">
                            {snippet ? (
                              <Highlight text={snippet.text} ranges={snippet.ranges} />
                            ) : (
                              <>
                                <span className="text-muted-foreground/60">
                                  {shortenWorkspace(conv.workspaceDir)}
                                </span>
                                {" · "}
                                {t("archivedHint")}
                              </>
                            )}
                          </span>
                        </div>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}

                {(convResults.length > 0 || archivedResults.length > 0) && hasCommands && (
                  <CommandSeparator />
                )}

                {shownActions.length > 0 && (
                  <CommandGroup className={GROUP} heading={t("group.actions")}>
                    {shownActions.map((a) => (
                      <CommandItem
                        key={a.id}
                        value={`action-${a.id}`}
                        onSelect={a.run}
                        className={ITEM}
                      >
                        <a.icon className="size-4" />
                        <span className="flex-1 truncate">{a.label}</span>
                        {a.shortcut && <ShortcutKeys accelerator={a.shortcut} />}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                )}

                {shownReasoning.length > 0 && (
                  <CommandGroup className={GROUP} heading={t("group.reasoning")}>
                    {shownReasoning.map(({ level, labelKey, hintKey, icon: Icon }) => {
                      const current = modelChoice.reasoning === level;
                      return (
                        <CommandItem
                          key={level}
                          value={`reason-${level}`}
                          onSelect={() => onModelChange({ ...modelChoice, reasoning: level })}
                          className={ITEM}
                        >
                          <Icon className="size-4" />
                          <span className="shrink-0 truncate">{t(labelKey)}</span>
                          <span className="max-w-[45%] truncate text-xs text-muted-foreground/70">
                            {t(hintKey)}
                          </span>
                          {current && <Check className="ml-auto size-3.5 opacity-70" />}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                )}
                {screenHits.length > 0 && (
                  <>
                    {(convResults.length > 0 || archivedResults.length > 0 || hasCommands) && (
                      <CommandSeparator />
                    )}
                    <CommandGroup
                      className={GROUP}
                      heading={
                        q
                          ? t("group.screenHistoryCount", { count: screenHits.length })
                          : t("group.screenHistoryRecent")
                      }
                    >
                      {screenHits.map((s) => (
                        <CommandItem
                          key={`screen-${s.id}`}
                          value={`screen-${s.id}`}
                          onSelect={() => onOpenScreenHistory(q, s)}
                          className={`${ITEM} items-start`}
                        >
                          {s.thumbPath || s.filePath ? (
                            <img
                              src={convertFileSrc(s.thumbPath || s.filePath)}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              className="mt-0.5 h-9 w-14 shrink-0 rounded border border-border object-cover"
                            />
                          ) : (
                            // Pixels pruned by tiered retention; text-only hit.
                            <div className="mt-0.5 h-9 w-14 shrink-0 rounded border border-border bg-muted" />
                          )}
                          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <div className="flex items-center gap-2">
                              <span className="min-w-0 flex-1 truncate font-medium">
                                {s.appName || t("screenFallback")}
                              </span>
                              <span className="min-w-12 shrink-0 text-right text-xs tabular-nums text-muted-foreground/70">
                                {formatRelativeTime(s.ts)}
                              </span>
                            </div>
                            <span className="truncate text-xs text-muted-foreground">
                              {(s.ocrText ?? "").replace(/\s+/g, " ").trim().slice(0, 120) ||
                                t("noRecognizedText")}
                            </span>
                          </div>
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  </>
                )}
              </>
            )}
          </CommandList>

          <div className="flex items-center justify-between border-t border-foreground/[0.07] bg-foreground/[0.025] px-4 py-2.5 text-xs text-muted-foreground">
            <span className="font-serif-display text-[13px] text-foreground/70">cetus</span>
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <Kbd className={KEYCAP}>↑</Kbd>
                <Kbd className={KEYCAP}>↓</Kbd>
                <span className="ml-0.5">{t("footer.navigate")}</span>
              </span>
              <span className="flex items-center gap-1">
                <Kbd className={KEYCAP}>
                  <CornerDownLeft className="size-3" />
                </Kbd>
                <span className="ml-0.5">{t("footer.open")}</span>
              </span>
              <span className="flex items-center gap-1">
                <Kbd className={KEYCAP}>esc</Kbd>
                <span className="ml-0.5">{t("footer.close")}</span>
              </span>
            </div>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
