"use client";
import { useEffect, useMemo, useState } from "react";
import { CornerDownLeft } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import type { Conversation, Owner, OwnerInboxItem, OwnerMetricPoint } from "@/lib/types";
import { MetricChart } from "./metric-chart";
import { WaitingList } from "./owner-inbox";
import { OwnerPulse } from "./owner-method";
import { EmptyNote, relativeTime, SectionLabel } from "./owner-status";
import { useOwnerRsi } from "./use-owner-rsi";

/** Requests shown in full before "View all"; more would bury the report. */
const WAITING_LIMIT = 3;

export function OwnerOverview({
  owner,
  version,
  open,
  asks,
  onShowInbox,
  onShowMethod,
  onOpenConversation,
}: {
  owner: Owner;
  version: string;
  /** Open inbox items. */
  open: OwnerInboxItem[];
  /** Runs blocked mid-turn on a question or permission. */
  asks: Conversation[];
  onShowInbox: () => void;
  onShowMethod: () => void;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const rsi = useOwnerRsi(owner.id, version);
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
  const pulse = owner.status !== "onboarding";
  // The pulse already draws the goal's own metric.
  const headline = pulse ? rsi?.series[0]?.name : undefined;
  const others = series.filter(([name]) => name !== headline);

  return (
    <div className="grid grid-cols-1 gap-6">
      {pulse && (
        <OwnerPulse rsi={rsi} onShowMethod={onShowMethod} />
      )}
      {open.length + asks.length > 0 && (
        <section>
          <SectionLabel>{t("state.waiting")}</SectionLabel>
          <WaitingList
            open={open}
            asks={asks}
            limit={WAITING_LIMIT}
            compact
            onShowAll={onShowInbox}
            onOpenConversation={onOpenConversation}
          />
        </section>
      )}

      <section>
        <SectionLabel>{t("overview.latestReport")}</SectionLabel>
        {report ? (
          <Card className="gap-0 px-4">
            <div className="flex h-5 items-center gap-2 text-xs text-muted-foreground">
              <span>{relativeTime(report.at)}</span>
              <span aria-hidden>·</span>
              <span>
                {report.progressed ? t("overview.progressed") : t("overview.noProgress")}
              </span>
              {owner.lastConversationId && (
                <Button
                  size="xs"
                  variant="ghost"
                  className="-mr-1.5 ml-auto text-muted-foreground"
                  onClick={() => onOpenConversation(owner.lastConversationId!)}
                >
                  {t("overview.openRun")}
                </Button>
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
          </Card>
        ) : (
          <EmptyNote>{t("overview.noReport")}</EmptyNote>
        )}
      </section>

      {(others.length > 0 || !headline) && (
        <section>
          <SectionLabel>
            {t(headline ? "overview.otherMetrics" : "overview.metrics")}
          </SectionLabel>
          {others.length > 0 ? (
            <div className="grid grid-cols-[repeat(auto-fit,minmax(15rem,1fr))] gap-3">
              {others.map(([name, pts]) => (
                <MetricChart key={name} name={name} points={pts} />
              ))}
            </div>
          ) : (
            <EmptyNote>{t("overview.noMetrics")}</EmptyNote>
          )}
        </section>
      )}

      <section>
        <SectionLabel>{t("message.title")}</SectionLabel>
        <Card className="gap-0 py-0 focus-within:border-(--field-focus-border) focus-within:ring-2 focus-within:ring-(--field-focus-halo)">
          <Textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={t("message.placeholder")}
            className="min-h-20 resize-none rounded-b-none border-0 bg-transparent px-4 py-3 shadow-none focus-visible:ring-0"
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="flex items-center justify-between border-t border-border py-2 pl-4 pr-2">
            <span className="text-xs text-muted-foreground">{t("message.hint")}</span>
            <Button size="sm" onClick={send} disabled={!message.trim() || sending} className="gap-1.5">
              {t("message.send")}
              <CornerDownLeft className="size-3.5" />
            </Button>
          </div>
        </Card>
      </section>
    </div>
  );
}
