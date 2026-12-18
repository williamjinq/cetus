"use client";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Owner, OwnerRun } from "@/lib/types";
import { relativeTime, useRunKindLabel } from "./owner-status";

/** Every run, newest first. Each row opens the run's conversation. */
export function OwnerActivity({
  owner,
  version,
  onOpenConversation,
}: {
  owner: Owner;
  version: string;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const kindLabel = useRunKindLabel();
  const [runs, setRuns] = useState<OwnerRun[] | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .listOwnerRuns(owner.id)
      .then((r) => alive && setRuns(r))
      .catch(() => alive && setRuns([]));
    return () => {
      alive = false;
    };
  }, [owner.id, version]);

  if (runs === null) return null;
  if (runs.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
        {t("activity.empty")}
      </p>
    );
  }
  return (
    <ol className="divide-y divide-border rounded-lg border border-border bg-card">
      {runs.map((r) => (
        <li key={r.conversationId}>
          <button
            type="button"
            onClick={() => onOpenConversation(r.conversationId)}
            disabled={r.title == null}
            className="group flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 disabled:cursor-default disabled:hover:bg-transparent"
          >
            <span className="w-20 shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">
              {relativeTime(r.startedAt)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="rounded border border-border px-1.5 text-[11px] text-muted-foreground">
                  {kindLabel(r.kind)}
                </span>
                <span className="truncate text-sm text-foreground">
                  {r.title ?? t("activity.deleted")}
                </span>
              </span>
              {r.report ? (
                <span
                  className={cn(
                    "mt-1 line-clamp-2 block text-xs leading-snug",
                    r.report.progressed ? "text-muted-foreground" : "text-red-600 dark:text-red-400",
                  )}
                >
                  {!r.report.progressed && `${t("overview.noProgress")} · `}
                  {r.report.summary}
                </span>
              ) : (
                <span className="mt-1 block text-xs text-muted-foreground/70">
                  {t("activity.noReport")}
                </span>
              )}
            </span>
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground/50 group-hover:text-muted-foreground" />
          </button>
        </li>
      ))}
    </ol>
  );
}
