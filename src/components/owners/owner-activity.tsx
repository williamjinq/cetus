"use client";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { Owner, OwnerRun } from "@/lib/types";
import { EmptyNote, relativeTime, useRunKindLabel } from "./owner-status";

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
      <EmptyNote>{t("activity.empty")}</EmptyNote>
    );
  }
  return (
    <Card asChild className="gap-0 overflow-hidden py-0">
      <ol className="divide-y divide-border">
        {runs.map((r) => (
          <li key={r.conversationId}>
            <button
              type="button"
              onClick={() => onOpenConversation(r.conversationId)}
              disabled={r.title == null}
              className="group flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors duration-(--motion-fast) hover:bg-accent/60 motion-reduce:transition-none disabled:cursor-default disabled:hover:bg-transparent"
            >
              <span className="w-20 shrink-0 pt-px text-xs tabular-nums text-muted-foreground">
                {relativeTime(r.startedAt)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex min-w-0 items-center gap-2">
                  <Badge>{kindLabel(r.kind)}</Badge>
                  <span className="min-w-0 truncate text-sm text-foreground">
                    {r.title ?? t("activity.deleted")}
                  </span>
                </span>
                {r.report ? (
                  <span
                    className={cn(
                      "mt-1 line-clamp-2 text-xs leading-snug",
                      r.report.progressed ? "text-muted-foreground" : "text-destructive",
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
    </Card>
  );
}
