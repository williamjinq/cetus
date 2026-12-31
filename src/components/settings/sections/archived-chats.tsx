"use client";

/* Hallmark · pre-emit critique: P5 H5 E4 S5 R5 V4
 * genre: modern-minimal · macrostructure: Workbench · designed-as-app */
// Full-window settings screen. Renders over the whole app (sidebar included)
// as a dedicated page rather than a modal dialog, with a left section rail and
// a scrollable content pane. Opened from the sidebar, the command palette, or
// ⌘, ; closed with Back or Esc.
import { useEffect, useRef, useState } from "react";
import { ArchiveRestore, ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { NumberInput } from "@/components/ui/number-input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/lib/i18n";
import { api, onAppEvent } from "@/lib/api";
import type { AutoArchiveSettings, Conversation } from "@/lib/types";
import { DEFAULT_AUTO_ARCHIVE_SETTINGS } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  ToggleRow,
  SectionHeading,
  SettingsGroup,
  SettingsRow,
  SettingsRowsSkeleton,
} from "../settings-controls";

// =============================================================================
// Archived chats
// =============================================================================

/** What archiving stops, and the opt-in auto-archive controls, shown atop the Archived chats page. */
function AutoArchiveSettingsBlock() {
  const { t } = useTranslation("settings");
  const [settings, setSettings] = useState<AutoArchiveSettings>(
    DEFAULT_AUTO_ARCHIVE_SETTINGS,
  );

  useEffect(() => {
    api
      .getAutoArchiveSettings()
      .then(setSettings)
      .catch(() => {});
  }, []);

  function update(patch: Partial<AutoArchiveSettings>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    api.setAutoArchiveSettings(next).catch(() => {});
  }

  return (
    <SettingsGroup className="mt-6">
      <ToggleRow
        id="archive-stop-jobs"
        label={t("archived.stopJobs.label")}
        description={t("archived.stopJobs.description")}
        checked={settings.stopJobs}
        onCheckedChange={(v) => update({ stopJobs: v })}
      />

      <ToggleRow
        id="auto-archive-enabled"
        label={t("autoArchive.enable.label")}
        description={t("autoArchive.enable.description")}
        checked={settings.enabled}
        onCheckedChange={(v) => update({ enabled: v })}
      />

      <SettingsRow
        className={cn(!settings.enabled && "pointer-events-none opacity-50")}
        htmlFor="auto-archive-value"
        label={t("autoArchive.threshold.label")}
        description={t("autoArchive.threshold.description")}
        control={
          <div className="flex items-center gap-1.5">
            <NumberInput
              id="auto-archive-value"
              min={1}
              fallback={1}
              className="w-20"
              value={settings.value}
              onValueChange={(v) => update({ value: v })}
            />
            <Select
              value={settings.unit}
              onValueChange={(v) =>
                update({ unit: v as AutoArchiveSettings["unit"] })
              }
            >
              <SelectTrigger className="w-24" id="auto-archive-unit">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hours">
                  {t("autoArchive.unit.hours")}
                </SelectItem>
                <SelectItem value="days">{t("autoArchive.unit.days")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        }
      />

      <div className="divide-y divide-border/60">
        <ToggleRow
          id="auto-delete-enabled"
          label={t("autoDelete.enable.label")}
          description={t("autoDelete.enable.description")}
          checked={settings.deleteEnabled}
          onCheckedChange={(v) => update({ deleteEnabled: v })}
        />

        <SettingsRow
          className={cn(!settings.deleteEnabled && "pointer-events-none opacity-50")}
          htmlFor="auto-delete-value"
          label={t("autoDelete.threshold.label")}
          description={t("autoDelete.threshold.description")}
          control={
            <div className="flex items-center gap-1.5">
              <NumberInput
                id="auto-delete-value"
                min={1}
                fallback={1}
                className="w-20"
                value={settings.deleteValue}
                onValueChange={(v) => update({ deleteValue: v })}
              />
              <Select
                value={settings.deleteUnit}
                onValueChange={(v) =>
                  update({ deleteUnit: v as AutoArchiveSettings["unit"] })
                }
              >
                <SelectTrigger className="w-24" id="auto-delete-unit">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="hours">
                    {t("autoArchive.unit.hours")}
                  </SelectItem>
                  <SelectItem value="days">
                    {t("autoArchive.unit.days")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          }
        />
      </div>
    </SettingsGroup>
  );
}

/** Archives run to thousands of rows; mounting them all froze the page. */
const PAGE_SIZE = 50;

export function ArchivedChatsSection({
  open,
  onConversationsChanged,
}: {
  open: boolean;
  onConversationsChanged?: (restored?: Conversation) => void;
}) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const [chats, setChats] = useState<Conversation[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [page, setPage] = useState(0);
  const listTop = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setError(null);
    try {
      const all = await api.listConversations(true);
      const archived = all
        .filter((c) => c.archivedAt != null && !c.ownerId)
        .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
      setChats(archived);
    } catch (e) {
      setError(String(e));
    }
  }

  // (Re)load whenever the page is opened, so the list is fresh each visit.
  useEffect(() => {
    if (open) {
      setPage(0);
      load();
    }
  }, [open]);

  // The auto-delete sweep purges rows out-of-band (including right after the
  // user lowers its threshold above); drop them live instead of waiting for
  // the next visit.
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    onAppEvent((e) => {
      if (e.type === "conversation_deleted") {
        setChats((cs) => (cs ? cs.filter((x) => x.id !== e.id) : cs));
        onConversationsChanged?.();
      }
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function restore(c: Conversation) {
    const originalIndex = chats?.findIndex((x) => x.id === c.id) ?? -1;
    setBusy(c.id);
    setError(null);
    // Restoring is the exact inverse of archive: local, reversible, and safe to
    // reflect immediately. Keep the row snapshot so a backend failure can put
    // it back without waiting for a full settings-page reload.
    setChats((cs) => (cs ? cs.filter((x) => x.id !== c.id) : cs));
    try {
      const restored = await api.archiveConversation(c.id, false);
      onConversationsChanged?.(restored);
    } catch (e) {
      setError(String(e));
      setChats((cs) => {
        if (!cs || cs.some((x) => x.id === c.id)) return cs;
        const insertionIndex = Math.min(Math.max(originalIndex, 0), cs.length);
        return [...cs.slice(0, insertionIndex), c, ...cs.slice(insertionIndex)];
      });
    } finally {
      setBusy(null);
    }
  }

  async function remove(c: Conversation) {
    setBusy(c.id);
    setError(null);
    try {
      await api.deleteConversation(c.id);
      setChats((cs) => (cs ? cs.filter((x) => x.id !== c.id) : cs));
      onConversationsChanged?.();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(null);
    }
  }

  async function deleteAll() {
    if (!chats?.length) return;
    setBusy("__all__");
    setError(null);
    try {
      await api.deleteArchivedConversations(chats.map((c) => c.id));
      await load();
      onConversationsChanged?.();
    } catch (e) {
      // Reconcile against the backend first (it clears the error).
      await load();
      setError(String(e));
    } finally {
      setBusy(null);
      setConfirmingAll(false);
    }
  }

  const count = chats?.length ?? 0;
  const deletingAll = busy === "__all__";
  const lastPage = Math.max(0, Math.ceil(count / PAGE_SIZE) - 1);
  // Restoring or deleting the last page's only row steps back a page.
  const current = Math.min(page, lastPage);
  const start = current * PAGE_SIZE;
  const visible = chats?.slice(start, start + PAGE_SIZE) ?? [];

  function goTo(next: number) {
    setPage(next);
    // Only scrolls when the list's start is off screen above.
    listTop.current?.scrollIntoView({ block: "nearest" });
  }

  return (
    <section>
      <SectionHeading
        title={t("archived.title")}
        description={t("archived.description")}
      />

      <AutoArchiveSettingsBlock />

      <div ref={listTop} className="mt-6" />
      {/* Sticky, so the page buttons stay put under the pointer: anywhere in
          the list, a repeated click could land on a row's delete button. */}
      <div className="sticky top-0 z-10 flex min-h-12 items-center gap-2 bg-background py-2">
        <p className="mr-auto px-0.5 text-xs font-medium tabular-nums text-muted-foreground">
          {chats === null
            ? t("archived.loading")
            : count === 0
              ? t("archived.empty")
              : lastPage > 0
                ? t("archived.range", {
                    from: start + 1,
                    to: start + visible.length,
                    count,
                  })
                : count === 1
                  ? t("archived.count.one", { count })
                  : t("archived.count.other", { count })}
        </p>
        {lastPage > 0 && !confirmingAll && (
          <>
            <Button
              size="icon"
              variant="outline"
              onClick={() => goTo(current - 1)}
              disabled={current === 0}
              aria-label={t("archived.previousPage")}
            >
              <ChevronLeft className="size-3.5" />
            </Button>
            <Button
              size="icon"
              variant="outline"
              onClick={() => goTo(current + 1)}
              disabled={current === lastPage}
              aria-label={t("archived.nextPage")}
            >
              <ChevronRight className="size-3.5" />
            </Button>
          </>
        )}
        {count > 0 &&
          (confirmingAll ? (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {t("archived.deleteAllPrompt", { count })}
              </span>
              <Button
                size="sm"
                variant="destructive"
                onClick={deleteAll}
                disabled={deletingAll}
              >
                {deletingAll ? t("archived.deleting") : tc("action.confirm")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setConfirmingAll(false)}
                disabled={deletingAll}
              >
                {tc("action.cancel")}
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5 text-destructive hover:text-destructive"
              onClick={() => setConfirmingAll(true)}
            >
              <Trash2 className="size-3.5" />
              {t("archived.deleteAll")}
            </Button>
          ))}
      </div>

      {chats === null && <SettingsRowsSkeleton />}
      {count > 0 && (
        <SettingsGroup className="mt-3">
          {visible.map((c) => {
            const rowBusy = busy === c.id || deletingAll;
            return (
              <div
                key={c.id}
                className="flex min-h-11 items-center justify-between gap-3 py-1.5 pr-2 pl-4 transition-colors hover:bg-card-hover motion-reduce:transition-none"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {c.title || t("archived.untitled")}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {c.archivedAt
                      ? t("archived.archivedOn", {
                          date: new Date(c.archivedAt).toLocaleDateString(),
                        })
                      : null}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5"
                    onClick={() => restore(c)}
                    disabled={rowBusy}
                  >
                    <ArchiveRestore className="size-3.5" />
                    {t("archived.restore")}
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive"
                    onClick={() => remove(c)}
                    disabled={rowBusy}
                    aria-label={t("archived.deleteAria")}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </SettingsGroup>
      )}

      {error && <div className="mt-4 text-xs text-destructive">{error}</div>}
    </section>
  );
}
