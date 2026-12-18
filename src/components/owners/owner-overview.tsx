"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CornerDownLeft, Inbox } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import type { Owner, OwnerMetricPoint } from "@/lib/types";
import { MetricChart } from "./metric-chart";
import { relativeTime } from "./owner-status";

export function OwnerOverview({
  owner,
  version,
  openInbox,
  onShowInbox,
  onOpenConversation,
}: {
  owner: Owner;
  version: string;
  openInbox: number;
  onShowInbox: () => void;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const [points, setPoints] = useState<OwnerMetricPoint[]>([]);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .ownerMetrics(owner.id)
      .then((p) => alive && setPoints(p))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [owner.id, version]);

  const series = useMemo(() => {
    const by = new Map<string, OwnerMetricPoint[]>();
    for (const p of points) {
      const list = by.get(p.name) ?? [];
      list.push(p);
      by.set(p.name, list);
    }
    // Most recently updated metric first: that is what the owner is working on.
    return [...by.entries()].sort(
      (a, b) =>
        Math.max(...b[1].map((p) => p.ts)) - Math.max(...a[1].map((p) => p.ts)),
    );
  }, [points]);

  async function send() {
    const text = message.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const conv = await api.messageOwner(owner.id, text);
      setMessage("");
      toast.success(t("message.sent"), {
        action: {
          label: t("message.open"),
          onClick: () => onOpenConversation(conv.id),
        },
      });
    } catch (e) {
      toast.error(String(e));
    } finally {
      setSending(false);
    }
  }

  const report = owner.lastReport;

  return (
    <div className="grid gap-5">
      {openInbox > 0 && (
        <button
          type="button"
          onClick={onShowInbox}
          className="flex items-center gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-left transition-colors hover:bg-amber-500/10"
        >
          <Inbox className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="flex-1 text-sm text-foreground">
            {t("overview.waiting", { count: openInbox })}
          </span>
          <ArrowRight className="size-4 text-muted-foreground" />
        </button>
      )}

      <section>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("overview.latestReport")}
        </h3>
        {report ? (
          <div className="rounded-lg border border-border bg-card px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{relativeTime(report.at)}</span>
              <span aria-hidden>·</span>
              <span>
                {report.progressed ? t("overview.progressed") : t("overview.noProgress")}
              </span>
              {owner.lastConversationId && (
                <button
                  type="button"
                  className="ml-auto hover:text-foreground hover:underline"
                  onClick={() => onOpenConversation(owner.lastConversationId!)}
                >
                  {t("overview.openRun")}
                </button>
              )}
            </div>
            <p className="mt-2 max-w-[65ch] whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {report.summary}
            </p>
            {report.next && (
              <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
                <span className="font-medium text-foreground/80">{t("overview.next")} </span>
                {report.next}
              </p>
            )}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            {t("overview.noReport")}
          </p>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("overview.metrics")}
        </h3>
        {series.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {series.map(([name, pts]) => (
              <MetricChart key={name} name={name} points={pts} />
            ))}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
            {t("overview.noMetrics")}
          </p>
        )}
      </section>

      <section>
        <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {t("message.title")}
        </h3>
        <div className="rounded-lg border border-border bg-card focus-within:ring-2 focus-within:ring-ring/40">
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t("message.placeholder")}
            className="min-h-20 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="flex items-center justify-between border-t border-border px-3 py-2">
            <span className="text-xs text-muted-foreground">{t("message.hint")}</span>
            <Button size="sm" onClick={send} disabled={!message.trim() || sending} className="gap-1.5">
              {t("message.send")}
              <CornerDownLeft className="size-3.5" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
