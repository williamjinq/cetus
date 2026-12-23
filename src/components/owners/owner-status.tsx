"use client";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import type { Owner, OwnerRunKind } from "@/lib/types";

export type OwnerDisplayState =
  | "onboarding"
  | "active"
  | "paused"
  | "stalled"
  | "waiting";

/** What the list and header show. "Waiting on you" outranks everything but
 *  Paused: an owner blocked on the human is the actionable fact. A run blocked
 *  mid-turn (`liveAsks`) outranks Paused too, since pausing only stops
 *  scheduled runs. */
export function ownerDisplayState(o: Owner, liveAsks: number): OwnerDisplayState {
  if (liveAsks > 0) return "waiting";
  if (o.status === "paused") return "paused";
  if (o.openInbox > 0) return "waiting";
  if (o.status === "onboarding") return "onboarding";
  if (o.stalled) return "stalled";
  return "active";
}

const DOT: Record<OwnerDisplayState, string> = {
  active: "bg-emerald-500",
  onboarding: "bg-sky-500",
  waiting: "bg-amber-500",
  stalled: "bg-red-500",
  paused: "bg-muted-foreground/40",
};

export function StatusDot({
  state,
  className,
}: {
  state: OwnerDisplayState;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full", DOT[state], className)}
    />
  );
}

const BADGE: Record<
  OwnerDisplayState,
  "success" | "info" | "warning" | "destructive" | "default"
> = {
  active: "success",
  onboarding: "info",
  waiting: "warning",
  stalled: "destructive",
  paused: "default",
};

/** Dot + label: state is never color alone. */
export function StatusPill({ owner, liveAsks }: { owner: Owner; liveAsks: number }) {
  const { t } = useTranslation("owners");
  const state = ownerDisplayState(owner, liveAsks);
  return (
    <Badge variant={BADGE[state]} className="gap-1.5">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
      {t(`state.${state}`)}
    </Badge>
  );
}

/** 11px muted section label (Linear). */
export function SectionLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h3 className={cn("mb-2 text-2xs font-medium text-muted-foreground", className)}>
      {children}
    </h3>
  );
}

/** Quiet empty state: a dashed, centered note. */
export function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

export function useRunKindLabel() {
  const { t } = useTranslation("owners");
  return (kind: OwnerRunKind | string) => t(`run.kind.${kind}`);
}

/** List-row next run, short enough to leave the name room: "10:00" when it
 *  is within a day, otherwise the weekday ("Thu") or date ("Jan 4"). The
 *  row's tooltip carries the full time. */
export function compactNextRun(ms: number): string {
  const d = new Date(ms);
  const diff = ms - Date.now();
  if (diff < 86_400_000) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  if (diff < 6 * 86_400_000) return d.toLocaleDateString([], { weekday: "short" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** "~/Developer/site" for display. */
export function shortPath(p: string): string {
  const home = p.match(/^\/Users\/[^/]+/)?.[0];
  return home ? `~${p.slice(home.length)}` : p;
}

export function relativeTime(ms: number | null | undefined): string {
  if (ms == null) return "—";
  const diff = Date.now() - ms;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const sign = diff >= 0 ? -1 : 1;
  if (abs < 60_000) return rtf.format(0, "minute");
  if (abs < 3_600_000) return rtf.format(sign * Math.round(abs / 60_000), "minute");
  if (abs < 86_400_000) return rtf.format(sign * Math.round(abs / 3_600_000), "hour");
  if (abs < 30 * 86_400_000)
    return rtf.format(sign * Math.round(abs / 86_400_000), "day");
  return new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
}
