"use client";
// An owner's schedules: ordinary automations tagged with its id. The owner
// manages them itself (`cetus owner schedule …`); the human can see, pause,
// run, remove, or add one here.

import { useEffect, useState } from "react";
import { Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { describeSchedule, formatLastRun, formatNextRun, WEEKDAYS } from "@/lib/automation";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Automation, AutomationSchedule, Owner, OwnerScheduleInput } from "@/lib/types";
import { shortPath, useRunKindLabel } from "./owner-status";

export function OwnerSchedule({
  owner,
  version,
  onOpenConversation,
}: {
  owner: Owner;
  version: string;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const { t: ta } = useTranslation("automation");
  const kindLabel = useRunKindLabel();
  const [items, setItems] = useState<Automation[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .listOwnerSchedules(owner.id)
      .then((s) => alive && setItems(s))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [owner.id, version, tick]);

  const refresh = () => setTick((n) => n + 1);

  async function toggle(a: Automation, enabled: boolean) {
    try {
      await api.editOwnerSchedule(owner.id, a.id, { enabled });
      refresh();
    } catch (e) {
      toast.error(String(e));
    }
  }

  async function runNow(a: Automation) {
    try {
      const conv = await api.runAutomationNow(a.id);
      onOpenConversation(conv.id);
    } catch (e) {
      toast.error(String(e));
    }
  }

  async function remove(a: Automation) {
    try {
      await api.removeOwnerSchedule(owner.id, a.id);
      refresh();
    } catch (e) {
      toast.error(String(e));
    }
  }

  if (items === null) return null;

  return (
    <div className="grid gap-4">
      <p className="text-xs text-muted-foreground">{t("schedule.explainer")}</p>
      {items.length === 0 && !adding && (
        <p className="rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
          {owner.status === "onboarding" ? t("schedule.emptyOnboarding") : t("schedule.empty")}
        </p>
      )}
      {items.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {items.map((a) => (
            <li
              key={a.id}
              className={cn("flex items-start gap-3 px-4 py-3", !a.enabled && "opacity-60")}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="rounded border border-border px-1.5 text-[11px] text-muted-foreground">
                    {kindLabel(a.runKind || "work")}
                  </span>
                  <span className="truncate text-sm font-medium text-foreground">{a.name}</span>
                </div>
                {a.prompt && (
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{a.prompt}</p>
                )}
                <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span>{describeSchedule(a.schedule)}</span>
                  {a.enabled && a.nextRunAt && (
                    <span>{ta("card.next", { time: formatNextRun(a.nextRunAt) })}</span>
                  )}
                  <span>{formatLastRun(a.lastRunAt)}</span>
                  {a.lastStatus === "skipped" && a.lastError && (
                    <span className="text-amber-700 dark:text-amber-400">
                      {t("schedule.skipped", { reason: a.lastError })}
                    </span>
                  )}
                  {a.workspaceDir !== owner.homeDir && (
                    <span className="font-mono">{shortPath(a.workspaceDir)}</span>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("schedule.runNow")}
                  onClick={() => runNow(a)}
                >
                  <Play className="size-3.5" />
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t("schedule.remove")}
                  onClick={() => remove(a)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
                <Switch
                  checked={a.enabled}
                  onCheckedChange={(v) => toggle(a, v)}
                  aria-label={t("schedule.enabled")}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <AddSchedule
          owner={owner}
          onCancel={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            refresh();
          }}
        />
      ) : (
        <div>
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" />
            {t("schedule.add")}
          </Button>
        </div>
      )}
    </div>
  );
}

type When = "daily" | "interval" | "cron";

function AddSchedule({
  owner,
  onCancel,
  onAdded,
}: {
  owner: Owner;
  onCancel: () => void;
  onAdded: () => void;
}) {
  const { t } = useTranslation("owners");
  const { t: ta } = useTranslation("automation");
  const kindLabel = useRunKindLabel();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<OwnerScheduleInput["kind"]>("work");
  const [note, setNote] = useState("");
  const [when, setWhen] = useState<When>("daily");
  const [time, setTime] = useState("09:00");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [hours, setHours] = useState(6);
  const [cron, setCron] = useState("0 9 * * 1");
  const [dir, setDir] = useState(owner.homeDir);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const schedule: AutomationSchedule =
      when === "daily"
        ? { kind: "daily", time, weekdays }
        : when === "interval"
          ? { kind: "interval", everyMinutes: Math.max(1, Math.round(hours * 60)) }
          : { kind: "cron", expr: cron.trim() };
    setBusy(true);
    try {
      await api.addOwnerSchedule(owner.id, {
        name: name.trim() || kindLabel(kind),
        note: note.trim(),
        kind,
        schedule,
        workspaceDir: dir === owner.homeDir ? null : dir,
      });
      onAdded();
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-3 rounded-lg border border-border bg-card px-4 py-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("schedule.namePlaceholder")}
        />
        <Select value={kind} onValueChange={(v) => setKind(v as OwnerScheduleInput["kind"])}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(["work", "review", "followup"] as const).map((k) => (
              <SelectItem key={k} value={k}>
                {kindLabel(k)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t("schedule.notePlaceholder")}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Select value={when} onValueChange={(v) => setWhen(v as When)}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="daily">{t("schedule.when.daily")}</SelectItem>
            <SelectItem value="interval">{t("schedule.when.interval")}</SelectItem>
            <SelectItem value="cron">{t("schedule.when.cron")}</SelectItem>
          </SelectContent>
        </Select>
        {when === "daily" && (
          <>
            <Input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-28"
            />
            <div className="flex gap-1">
              {WEEKDAYS.map((d) => {
                const on = weekdays.includes(d.value);
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() =>
                      setWeekdays((w) =>
                        on ? w.filter((x) => x !== d.value) : [...w, d.value],
                      )
                    }
                    className={cn(
                      "size-7 rounded-md border text-xs transition-colors",
                      on
                        ? "border-foreground bg-foreground text-background"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                    aria-pressed={on}
                  >
                    {ta(d.shortKey)}
                  </button>
                );
              })}
            </div>
          </>
        )}
        {when === "interval" && (
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            {t("schedule.every")}
            <Input
              type="number"
              min={1}
              value={hours}
              onChange={(e) => setHours(Number(e.target.value) || 1)}
              className="w-20"
            />
            {t("schedule.hours")}
          </label>
        )}
        {when === "cron" && (
          <Input
            value={cron}
            onChange={(e) => setCron(e.target.value)}
            className="w-40 font-mono"
          />
        )}
      </div>
      {owner.workspaces.length > 0 && (
        <Select value={dir} onValueChange={setDir}>
          <SelectTrigger className="w-full sm:w-96">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={owner.homeDir}>{t("schedule.runInHome")}</SelectItem>
            {owner.workspaces.map((w) => (
              <SelectItem key={w.dir} value={w.dir}>
                {t("schedule.runIn", { dir: shortPath(w.dir) })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button size="sm" onClick={submit} disabled={busy}>
          {t("schedule.save")}
        </Button>
      </div>
    </div>
  );
}
