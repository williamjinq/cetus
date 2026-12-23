"use client";
// The Owners page: a list of owners on the left, the selected owner on the
// right (overview, activity, inbox, schedule, memory, settings). State comes
// from the shared owners store, so agent-driven changes land live.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  FolderOpen,
  MessagesSquare,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Target,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BACKENDS } from "@/components/chat/backend-picker";
import { api } from "@/lib/api";
import { formatNextRun } from "@/lib/automation";
import { useTranslation } from "@/lib/i18n";
import { useOwnersBootstrap, useOwnersStore } from "@/lib/owners-store";
import { cn } from "@/lib/utils";
import { useOwnerAsks } from "@/lib/owner-asks";
import type { Conversation, Owner } from "@/lib/types";
import { BetaBadge } from "./beta-badge";
import { NewOwnerDialog } from "./new-owner-dialog";
import { OwnerActivity } from "./owner-activity";
import { OwnerInbox } from "./owner-inbox";
import { OwnerMemory } from "./owner-memory";
import { OwnerOverview } from "./owner-overview";
import { OwnerSchedule } from "./owner-schedule";
import { OwnerSettings } from "./owner-settings";
import {
  compactNextRun,
  ownerDisplayState,
  relativeTime,
  shortPath,
  StatusDot,
  StatusPill,
} from "./owner-status";

interface Props {
  /** Every loaded conversation; owner runs blocked on the user come from it. */
  conversations: Conversation[];
  /** Open a conversation (an owner run); it docks in this page's right pane. */
  onOpenConversation: (id: string) => void;
  /** The docked run session, shown in place of the owner detail. */
  session?: React.ReactNode;
  sessionOpen?: boolean;
  onCloseSession?: () => void;
}

type Tab = "overview" | "activity" | "inbox" | "schedule" | "memory" | "settings";

export function OwnersView({
  conversations,
  onOpenConversation,
  session,
  sessionOpen = false,
  onCloseSession,
}: Props) {
  useOwnersBootstrap();
  const { t } = useTranslation("owners");
  const owners = useOwnersStore((s) => s.owners);
  const loaded = useOwnersStore((s) => s.loaded);
  const selectedId = useOwnersStore((s) => s.selectedId);
  const select = useOwnersStore((s) => s.select);
  const [newOpen, setNewOpen] = useState(false);
  const asksOf = useOwnerAsks(conversations);

  // Keep a valid selection: fall back to the first owner.
  useEffect(() => {
    if (owners.length === 0) return;
    if (!selectedId || !owners.some((o) => o.id === selectedId)) {
      select(owners[0].id);
    }
  }, [owners, selectedId, select]);

  const selected = owners.find((o) => o.id === selectedId) ?? null;

  // Esc closes the docked run — unless something layered on top (a menu,
  // popover, dialog) or a text selection should take it first.
  useEffect(() => {
    if (!sessionOpen || !onCloseSession) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      if (
        document.querySelector(
          "[data-radix-popper-content-wrapper], [role=dialog], [role=listbox]",
        )
      )
        return;
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && sel.toString().trim()) return;
      e.preventDefault();
      onCloseSession();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sessionOpen, onCloseSession]);

  const dialog = (
    <NewOwnerDialog
      open={newOpen}
      onOpenChange={setNewOpen}
      onCreated={(owner, conversationId) => {
        select(owner.id);
        // Onboarding is a conversation: take the user straight into it.
        if (conversationId) onOpenConversation(conversationId);
      }}
    />
  );

  if (loaded && owners.length === 0) {
    return (
      <div className="scrollbar-slim flex-1 overflow-y-auto px-6 pb-10 pt-2">
        <div className="mx-auto w-full max-w-3xl pt-12">
          <OwnersIntro onNew={() => setNewOpen(true)} />
        </div>
        {dialog}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-60 shrink-0 flex-col border-r border-border">
        <div className="flex h-11 shrink-0 items-center justify-between pl-4 pr-2.5">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-foreground">
            {t("view.title")}
            <BetaBadge />
          </h2>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("view.new")}
            onClick={() => setNewOpen(true)}
          >
            <Plus className="size-4" />
          </Button>
        </div>
        <nav className="scrollbar-slim flex flex-1 flex-col gap-px overflow-y-auto px-2 pb-3">
          {owners.map((o) => (
            <OwnerRow
              key={o.id}
              owner={o}
              liveAsks={asksOf(o.id).length}
              active={o.id === selectedId}
              onClick={() => {
                select(o.id);
                if (sessionOpen) onCloseSession?.();
              }}
            />
          ))}
        </nav>
      </aside>
      {sessionOpen && session ? (
        <section className="flex min-h-0 min-w-0 flex-1 flex-col">{session}</section>
      ) : (
      <section className="scrollbar-slim min-w-0 flex-1 overflow-y-auto">
        {selected && (
          <OwnerDetail
            key={selected.id}
            owner={selected}
            asks={asksOf(selected.id)}
            onOpenConversation={onOpenConversation}
          />
        )}
      </section>
      )}
      {dialog}
    </div>
  );
}

function OwnerRow({
  owner,
  liveAsks,
  active,
  onClick,
}: {
  owner: Owner;
  liveAsks: number;
  active: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation("owners");
  const state = ownerDisplayState(owner, liveAsks);
  const waiting = owner.openInbox + liveAsks;
  const status =
    waiting > 0
      ? t("row.waiting", { count: waiting })
      : owner.status === "paused"
        ? t("state.paused")
        : owner.nextRunAt
          ? t("row.next", { time: formatNextRun(owner.nextRunAt) })
          : t(`state.${state}`);
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${owner.name} · ${status}`}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex h-[30px] w-full min-w-0 shrink-0 items-center gap-2 rounded-md px-2 text-left text-sm transition-colors duration-(--motion-fast) motion-reduce:transition-none",
        active
          ? "bg-sidebar-accent font-medium text-foreground"
          : "text-muted-foreground hover:bg-accent hover:text-foreground",
      )}
    >
      <StatusDot state={state} />
      <span className="min-w-0 flex-1 truncate">{owner.name}</span>
      <span className="sr-only">{status}</span>
      {waiting > 0 ? (
        <Badge variant="warning" aria-hidden className="h-4 min-w-4 px-1">
          {waiting}
        </Badge>
      ) : owner.status !== "paused" && owner.nextRunAt ? (
        <span aria-hidden className="shrink-0 text-2xs font-normal tabular-nums text-muted-foreground">
          {compactNextRun(owner.nextRunAt)}
        </span>
      ) : null}
    </button>
  );
}

function OwnersIntro({ onNew }: { onNew: () => void }) {
  const { t } = useTranslation("owners");
  const steps = ["intro.step1", "intro.step2", "intro.step3", "intro.step4"];
  return (
    <Card className="gap-0 px-6 py-7">
      <span className="tactile-card flex size-9 items-center justify-center rounded-lg border-border/70 bg-card text-muted-foreground">
        <Target className="size-4.5" />
      </span>
      <h2 className="mt-4 flex items-center gap-2 text-xl font-semibold tracking-tight text-foreground">
        {t("intro.title")}
        <BetaBadge />
      </h2>
      <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
        {t("intro.body")}
      </p>
      <ol className="mt-5 grid gap-3 sm:grid-cols-2">
        {steps.map((k, i) => (
          <li key={k} className="flex gap-2.5 text-sm">
            <Badge className="mt-px min-w-5">{i + 1}</Badge>
            <span className="text-muted-foreground">{t(k)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-xs text-muted-foreground">{t("intro.examples")}</p>
      <div className="mt-6">
        <Button onClick={onNew}>
          <Plus className="size-4" />
          {t("view.new")}
        </Button>
      </div>
    </Card>
  );
}

function OwnerDetail({
  owner,
  asks,
  onOpenConversation,
}: {
  owner: Owner;
  /** Runs blocked mid-turn on a question or permission. */
  asks: Conversation[];
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const inbox = useOwnersStore((s) => s.inbox);
  const myInbox = useMemo(
    () => inbox.filter((i) => i.ownerId === owner.id),
    [inbox, owner.id],
  );
  // Always the Overview: it leads with whatever is waiting on the user, next to
  // the report and metrics needed to decide.
  const [tab, setTab] = useState<Tab>("overview");
  const waiting = owner.openInbox + asks.length;
  const [busy, setBusy] = useState(false);
  const backend = BACKENDS.find((b) => b.id === owner.backend);
  // Bumps whenever the owner changes in a way that may change its runs,
  // metrics, or schedules — the tabs refetch on it.
  const version = `${owner.updatedAt}:${owner.runCount}:${owner.nextRunAt}:${owner.lastReport?.at ?? 0}`;

  async function run(kind: "work" | "review") {
    setBusy(true);
    try {
      const conv = await api.runOwnerNow(owner.id, kind);
      onOpenConversation(conv.id);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function togglePause() {
    try {
      await api.setOwnerPaused(owner.id, owner.status !== "paused");
    } catch (e) {
      toast.error(String(e));
    }
  }

  async function remove() {
    if (!window.confirm(t("delete.confirm", { name: owner.name }))) return;
    try {
      const home = await api.deleteOwner(owner.id);
      toast.success(t("delete.done", { path: shortPath(home) }));
    } catch (e) {
      toast.error(String(e));
    }
  }

  const onboarding = owner.status === "onboarding";

  return (
    <div className="mx-auto w-full min-w-0 max-w-4xl px-8 pb-12 pt-5">
      <header className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <div className="min-w-0 flex-[1_1_20rem]">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight text-foreground" title={owner.name}>
              {owner.name}
            </h1>
            <StatusPill owner={owner} liveAsks={asks.length} />
          </div>
          <OwnerGoal goal={owner.goal} />
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!onboarding && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="gap-1.5" disabled={busy}>
                  <Play className="size-3.5" />
                  {t("action.runNow")}
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => run("work")}>
                  {t("action.runWork")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => run("review")}>
                  {t("action.runReview")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button size="sm" variant="outline" className="gap-1.5" onClick={togglePause}>
            {owner.status === "paused" ? (
              <>
                <Play className="size-3.5" />
                {t("action.resume")}
              </>
            ) : (
              <>
                <Pause className="size-3.5" />
                {t("action.pause")}
              </>
            )}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={t("action.more")}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => api.openPath(owner.homeDir)}>
                <FolderOpen className="size-3.5" />
                {t("action.openHome")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={remove}>
                <Trash2 className="size-3.5" />
                {t("action.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <Meta label={t("meta.nextRun")}>
          {owner.status === "paused"
            ? t("state.paused")
            : owner.nextRunAt
              ? formatNextRun(owner.nextRunAt)
              : "—"}
        </Meta>
        <Meta label={t("meta.lastRun")}>{relativeTime(owner.lastRunAt)}</Meta>
        <Meta label={t("meta.runsToday")}>
          {owner.runsToday}/{owner.maxRunsPerDay}
        </Meta>
        <Meta label={t("meta.runtime")}>{backend?.label ?? owner.backend}</Meta>
        <Meta label={t("meta.home")}>
          <button
            type="button"
            className="block max-w-[48ch] truncate font-mono hover:text-foreground hover:underline"
            title={owner.homeDir}
            onClick={() => api.openPath(owner.homeDir)}
          >
            {shortPath(owner.homeDir)}
          </button>
        </Meta>
      </dl>

      {/* The Overview and Inbox already show the request itself. */}
      {onboarding && !(waiting > 0 && (tab === "overview" || tab === "inbox")) && (
        <Card
          size="sm"
          className="mt-4 flex-row items-center gap-3 border-info/35 bg-info/5 px-4"
        >
          <MessagesSquare className="size-4 shrink-0 text-info" />
          <p className="min-w-0 flex-1 text-sm text-foreground">
            {asks.length > 0
              ? t("onboarding.asking")
              : owner.openInbox > 0
                ? t("onboarding.charterReady")
                : t("onboarding.inProgress")}
          </p>
          {waiting > 0 ? (
            <Button size="sm" onClick={() => setTab("overview")}>
              {asks.length > 0 ? t("onboarding.answer") : t("onboarding.review")}
            </Button>
          ) : owner.lastConversationId ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => onOpenConversation(owner.lastConversationId!)}
            >
              {t("onboarding.continue")}
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => api.runOwnerNow(owner.id, "onboard").then((c) => onOpenConversation(c.id)).catch((e) => toast.error(String(e)))}>
              {t("onboarding.start")}
            </Button>
          )}
        </Card>
      )}
      {owner.stalled && owner.status !== "paused" && (
        <Card
          size="sm"
          className="mt-4 border-destructive/30 bg-destructive/5 px-4 text-foreground"
        >
          {t("stalled.body", { count: owner.stallCount })}
        </Card>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="mt-6 min-w-0 flex-col gap-0">
        <TabsList variant="line" className="h-auto w-full justify-start gap-4 rounded-none border-b border-border p-0 [&>button]:-mb-px [&>button]:flex-none [&>button]:rounded-none [&>button]:border-0 [&>button]:border-b-2 [&>button]:border-transparent [&>button]:px-0.5 [&>button]:pb-2 [&>button]:pt-1 [&>button[data-state=active]]:border-foreground [&>button[data-state=active]]:text-foreground">
          <TabsTrigger value="overview">{t("tab.overview")}</TabsTrigger>
          <TabsTrigger value="activity">{t("tab.activity")}</TabsTrigger>
          <TabsTrigger value="inbox">
            {t("tab.inbox")}
            {waiting > 0 && (
              <Badge variant="warning" className="ml-1 h-4 min-w-4 px-1">
                {waiting}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="schedule">{t("tab.schedule")}</TabsTrigger>
          <TabsTrigger value="memory">{t("tab.memory")}</TabsTrigger>
          <TabsTrigger value="settings">{t("tab.settings")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="pt-5">
          <OwnerOverview
            owner={owner}
            version={version}
            open={myInbox.filter((i) => i.status === "open")}
            asks={asks}
            onShowInbox={() => setTab("inbox")}
            onOpenConversation={onOpenConversation}
          />
        </TabsContent>
        <TabsContent value="activity" className="pt-5">
          <OwnerActivity
            owner={owner}
            version={version}
            onOpenConversation={onOpenConversation}
          />
        </TabsContent>
        <TabsContent value="inbox" className="pt-5">
          <OwnerInbox items={myInbox} asks={asks} onOpenConversation={onOpenConversation} />
        </TabsContent>
        <TabsContent value="schedule" className="pt-5">
          <OwnerSchedule owner={owner} version={version} onOpenConversation={onOpenConversation} />
        </TabsContent>
        <TabsContent value="memory" className="pt-5">
          <OwnerMemory owner={owner} version={version} />
        </TabsContent>
        <TabsContent value="settings" className="pt-5">
          <OwnerSettings owner={owner} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** The goal, clamped to three lines with a toggle once it overflows. */
function OwnerGoal({ goal }: { goal: string }) {
  const { t } = useTranslation("owners");
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      if (!expanded) setClamped(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [goal, expanded]);

  if (!goal.trim()) return null;
  return (
    <div className="mt-1 max-w-[70ch]">
      <p
        ref={ref}
        className={cn(
          "whitespace-pre-line text-sm leading-relaxed text-muted-foreground",
          !expanded && "line-clamp-3",
        )}
      >
        {goal}
      </p>
      {(clamped || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-0.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {expanded ? t("goal.less") : t("goal.more")}
        </button>
      )}
    </div>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <dt className="shrink-0">{label}</dt>
      <dd className="min-w-0 tabular-nums text-foreground/80">{children}</dd>
    </div>
  );
}
