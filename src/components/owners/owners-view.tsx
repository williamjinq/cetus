"use client";
// The Owners page: a list of owners on the left, the selected owner on the
// right (overview, activity, inbox, schedule, memory, settings). State comes
// from the shared owners store, so agent-driven changes land live.

import { useEffect, useMemo, useState } from "react";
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
import { Button } from "@/components/ui/button";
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
import type { Owner } from "@/lib/types";
import { NewOwnerDialog } from "./new-owner-dialog";
import { OwnerActivity } from "./owner-activity";
import { OwnerInbox } from "./owner-inbox";
import { OwnerMemory } from "./owner-memory";
import { OwnerOverview } from "./owner-overview";
import { OwnerSchedule } from "./owner-schedule";
import { OwnerSettings } from "./owner-settings";
import {
  ownerDisplayState,
  relativeTime,
  shortPath,
  StatusDot,
  StatusPill,
} from "./owner-status";

interface Props {
  /** Open a conversation (an owner run) in the chat. */
  onOpenConversation: (id: string) => void;
}

type Tab = "overview" | "activity" | "inbox" | "schedule" | "memory" | "settings";

export function OwnersView({ onOpenConversation }: Props) {
  useOwnersBootstrap();
  const { t } = useTranslation("owners");
  const owners = useOwnersStore((s) => s.owners);
  const loaded = useOwnersStore((s) => s.loaded);
  const selectedId = useOwnersStore((s) => s.selectedId);
  const select = useOwnersStore((s) => s.select);
  const [newOpen, setNewOpen] = useState(false);

  // Keep a valid selection: fall back to the first owner.
  useEffect(() => {
    if (owners.length === 0) return;
    if (!selectedId || !owners.some((o) => o.id === selectedId)) {
      select(owners[0].id);
    }
  }, [owners, selectedId, select]);

  const selected = owners.find((o) => o.id === selectedId) ?? null;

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
      <div className="scrollbar-slim flex-1 overflow-y-auto px-4 pb-6 pt-2">
        <div className="mx-auto w-full max-w-3xl pt-10">
          <OwnersIntro onNew={() => setNewOpen(true)} />
        </div>
        {dialog}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-60 shrink-0 flex-col border-r border-border">
        <div className="flex items-center justify-between px-3 pb-2 pt-2">
          <h2 className="text-sm font-semibold text-foreground">{t("view.title")}</h2>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={t("view.new")}
            onClick={() => setNewOpen(true)}
          >
            <Plus className="size-4" />
          </Button>
        </div>
        <nav className="scrollbar-slim flex-1 overflow-y-auto px-2 pb-3">
          {owners.map((o) => (
            <OwnerRow
              key={o.id}
              owner={o}
              active={o.id === selectedId}
              onClick={() => select(o.id)}
            />
          ))}
        </nav>
      </aside>
      <section className="scrollbar-slim min-w-0 flex-1 overflow-y-auto">
        {selected && (
          <OwnerDetail
            key={selected.id}
            owner={selected}
            onOpenConversation={onOpenConversation}
          />
        )}
      </section>
      {dialog}
    </div>
  );
}

function OwnerRow({
  owner,
  active,
  onClick,
}: {
  owner: Owner;
  active: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation("owners");
  const state = ownerDisplayState(owner);
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
        active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60",
      )}
    >
      <StatusDot state={state} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{owner.name}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {owner.openInbox > 0
            ? t("row.waiting", { count: owner.openInbox })
            : owner.status === "paused"
              ? t("state.paused")
              : owner.nextRunAt
                ? t("row.next", { time: formatNextRun(owner.nextRunAt) })
                : t(`state.${state}`)}
        </span>
      </span>
    </button>
  );
}

function OwnersIntro({ onNew }: { onNew: () => void }) {
  const { t } = useTranslation("owners");
  const steps = ["intro.step1", "intro.step2", "intro.step3", "intro.step4"];
  return (
    <div className="rounded-xl border border-border bg-card px-6 py-8">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Target className="size-5" />
      </span>
      <h2 className="mt-4 text-lg font-semibold text-foreground">{t("intro.title")}</h2>
      <p className="mt-1 max-w-xl text-sm leading-relaxed text-muted-foreground">
        {t("intro.body")}
      </p>
      <ol className="mt-5 grid gap-3 sm:grid-cols-2">
        {steps.map((k, i) => (
          <li key={k} className="flex gap-3 text-sm">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-border text-xs tabular-nums text-muted-foreground">
              {i + 1}
            </span>
            <span className="text-muted-foreground">{t(k)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-5 text-xs text-muted-foreground">{t("intro.examples")}</p>
      <Button className="mt-6 gap-1.5" onClick={onNew}>
        <Plus className="size-4" />
        {t("view.new")}
      </Button>
    </div>
  );
}

function OwnerDetail({
  owner,
  onOpenConversation,
}: {
  owner: Owner;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const inbox = useOwnersStore((s) => s.inbox);
  const myInbox = useMemo(
    () => inbox.filter((i) => i.ownerId === owner.id),
    [inbox, owner.id],
  );
  const [tab, setTab] = useState<Tab>(owner.openInbox > 0 ? "inbox" : "overview");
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
    <div className="mx-auto w-full max-w-4xl px-6 pb-10 pt-4">
      <header className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="truncate text-lg font-semibold text-foreground">{owner.name}</h1>
            <StatusPill owner={owner} />
          </div>
          <p className="mt-1 line-clamp-3 max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
            {owner.goal}
          </p>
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
          <Button size="sm" variant="ghost" className="gap-1.5" onClick={togglePause}>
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
            className="font-mono hover:text-foreground hover:underline"
            onClick={() => api.openPath(owner.homeDir)}
          >
            {shortPath(owner.homeDir)}
          </button>
        </Meta>
      </dl>

      {onboarding && (
        <div className="mt-4 flex items-center gap-3 rounded-lg border border-sky-500/30 bg-sky-500/5 px-4 py-3">
          <MessagesSquare className="size-4 shrink-0 text-sky-600 dark:text-sky-400" />
          <p className="min-w-0 flex-1 text-sm text-foreground">
            {owner.openInbox > 0 ? t("onboarding.charterReady") : t("onboarding.inProgress")}
          </p>
          {owner.openInbox > 0 ? (
            <Button size="sm" onClick={() => setTab("inbox")}>
              {t("onboarding.review")}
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
        </div>
      )}
      {owner.stalled && owner.status !== "paused" && (
        <div className="mt-4 rounded-lg border border-red-500/30 bg-red-500/5 px-4 py-3 text-sm text-foreground">
          {t("stalled.body", { count: owner.stallCount })}
        </div>
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="mt-5 flex-col gap-0">
        <TabsList variant="line" className="h-auto w-full justify-start gap-4 rounded-none border-b border-border p-0 [&>button]:-mb-px [&>button]:flex-none [&>button]:rounded-none [&>button]:border-0 [&>button]:border-b-2 [&>button]:border-transparent [&>button]:px-0.5 [&>button]:pb-2 [&>button]:pt-1 [&>button[data-state=active]]:border-foreground [&>button[data-state=active]]:text-foreground">
          <TabsTrigger value="overview">{t("tab.overview")}</TabsTrigger>
          <TabsTrigger value="activity">{t("tab.activity")}</TabsTrigger>
          <TabsTrigger value="inbox">
            {t("tab.inbox")}
            {owner.openInbox > 0 && (
              <span className="ml-1 rounded-full bg-amber-500/15 px-1.5 text-[11px] tabular-nums text-amber-700 dark:text-amber-300">
                {owner.openInbox}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="schedule">{t("tab.schedule")}</TabsTrigger>
          <TabsTrigger value="memory">{t("tab.memory")}</TabsTrigger>
          <TabsTrigger value="settings">{t("tab.settings")}</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="pt-4">
          <OwnerOverview
            owner={owner}
            version={version}
            openInbox={myInbox.filter((i) => i.status === "open").length}
            onShowInbox={() => setTab("inbox")}
            onOpenConversation={onOpenConversation}
          />
        </TabsContent>
        <TabsContent value="activity" className="pt-4">
          <OwnerActivity
            owner={owner}
            version={version}
            onOpenConversation={onOpenConversation}
          />
        </TabsContent>
        <TabsContent value="inbox" className="pt-4">
          <OwnerInbox items={myInbox} onOpenConversation={onOpenConversation} />
        </TabsContent>
        <TabsContent value="schedule" className="pt-4">
          <OwnerSchedule owner={owner} version={version} onOpenConversation={onOpenConversation} />
        </TabsContent>
        <TabsContent value="memory" className="pt-4">
          <OwnerMemory owner={owner} version={version} />
        </TabsContent>
        <TabsContent value="settings" className="pt-4">
          <OwnerSettings owner={owner} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1.5">
      <dt>{label}</dt>
      <dd className="text-foreground/80">{children}</dd>
    </div>
  );
}
