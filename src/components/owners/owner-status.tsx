"use client";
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
 *  Paused: an owner blocked on the human is the actionable fact. */
export function ownerDisplayState(o: Owner): OwnerDisplayState {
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

/** Dot + label: state is never color alone. */
export function StatusPill({ owner }: { owner: Owner }) {
  const { t } = useTranslation("owners");
  const state = ownerDisplayState(owner);
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
      <StatusDot state={state} />
      {t(`state.${state}`)}
    </span>
  );
}

export function useRunKindLabel() {
  const { t } = useTranslation("owners");
  return (kind: OwnerRunKind | string) => t(`run.kind.${kind}`);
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
