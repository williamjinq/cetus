"use client";
// What owners need from the human. Approvals and the charter get
// Approve / Reject; questions and blockers get an answer box. Every decision
// is handed to the owner, which starts a run to act on it. Runs blocked
// mid-turn on a live question or permission come first, answered in place.

import { useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowRight, Check, MessageSquare, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { CliControlCard } from "@/components/chat/cli-control-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { describeSchedule } from "@/lib/automation";
import { useTranslation } from "@/lib/i18n";
import { markdownComponents, markdownUrlTransform } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import type { Conversation, OwnerInboxItem, OwnerScheduleInput } from "@/lib/types";
import { EmptyNote, relativeTime, SectionLabel, useRunKindLabel } from "./owner-status";

/** Everything waiting on the user, blocked runs first. The Overview shows the
 *  first few with long bodies folded; the Inbox tab shows it all. */
export function WaitingList({
  open,
  asks,
  limit = Infinity,
  compact = false,
  onShowAll,
  onOpenConversation,
}: {
  open: OwnerInboxItem[];
  asks: Conversation[];
  limit?: number;
  compact?: boolean;
  onShowAll?: () => void;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const total = asks.length + open.length;
  const shownAsks = asks.slice(0, limit);
  const shownOpen = open.slice(0, Math.max(0, limit - shownAsks.length));
  return (
    <div className="grid grid-cols-1 gap-3">
      {shownAsks.map((c) => (
        <LiveAsk key={c.id} run={c} onOpenConversation={onOpenConversation} />
      ))}
      {shownOpen.map((i) => (
        <OpenItem
          key={i.id}
          item={i}
          compact={compact}
          onOpenConversation={onOpenConversation}
        />
      ))}
      {total > limit && onShowAll && (
        <Button
          size="sm"
          variant="ghost"
          onClick={onShowAll}
          className="justify-self-start text-muted-foreground"
        >
          {t("overview.viewAll", { count: total })}
          <ArrowRight className="size-3.5" />
        </Button>
      )}
    </div>
  );
}

export function OwnerInbox({
  items,
  asks,
  onOpenConversation,
}: {
  items: OwnerInboxItem[];
  asks: Conversation[];
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const open = items.filter((i) => i.status === "open");
  const done = items.filter((i) => i.status !== "open").slice(0, 20);
  return (
    <div className="grid grid-cols-1 gap-6">
      {open.length + asks.length === 0 ? (
        <EmptyNote>{t("inbox.empty")}</EmptyNote>
      ) : (
        <WaitingList open={open} asks={asks} onOpenConversation={onOpenConversation} />
      )}
      {done.length > 0 && (
        <section>
          <SectionLabel>{t("inbox.resolved")}</SectionLabel>
          <Card asChild className="gap-0 py-0">
            <ul className="divide-y divide-border">
              {done.map((i) => (
                <li key={i.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                  <span className="w-20 shrink-0 pt-px text-xs text-muted-foreground">
                    {t(`inbox.status.${i.status}`)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-foreground/90" title={i.title}>{i.title}</span>
                    {i.response && (
                      <span
                        className="mt-0.5 line-clamp-2 text-xs leading-snug text-muted-foreground"
                        title={i.response}
                      >
                        “{i.response}”
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 whitespace-nowrap pt-px text-xs text-muted-foreground">
                    {i.deliveredAt ? t("inbox.delivered") : t("inbox.pending")}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

/** A run stopped mid-turn until the user answers its question or prompt. */
function LiveAsk({
  run,
  onOpenConversation,
}: {
  run: Conversation;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  return (
    <Card asChild className="gap-0 border-warning/40 py-0">
      <article>
        <header className="flex items-center gap-2 px-4 pt-3">
          <Badge variant="warning">{t("inbox.live")}</Badge>
          <h4
            className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
            title={run.title}
          >
            {run.title}
          </h4>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => onOpenConversation(run.id)}
            className="shrink-0 text-muted-foreground"
          >
            <MessageSquare className="size-3.5" />
            {t("inbox.openRun")}
          </Button>
        </header>
        <div className="px-4 pb-3 pt-2">
          <CliControlCard convId={run.id} variant="inline" />
        </div>
      </article>
    </Card>
  );
}

/** A body folded to a preview height, with a toggle once it overflows. The
 *  decision buttons sit outside it, so they stay in reach. */
function FoldedBody({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation("owners");
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const box = outer.current;
    const content = inner.current;
    if (!box || !content || expanded) return;
    const measure = () => setOverflows(content.offsetHeight > box.clientHeight + 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(content);
    return () => ro.disconnect();
  }, [expanded]);

  return (
    <div>
      <div
        ref={outer}
        className={cn(
          !expanded && "max-h-48 overflow-hidden",
          !expanded && overflows && "[mask-image:linear-gradient(to_bottom,black_70%,transparent)]",
        )}
      >
        {/* flow-root keeps the first and last margins inside the measurement. */}
        <div ref={inner} className="flow-root">
          {children}
        </div>
      </div>
      {(overflows || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="mx-4 mt-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {expanded ? t("goal.less") : t("goal.more")}
        </button>
      )}
    </div>
  );
}

function OpenItem({
  item,
  compact,
  onOpenConversation,
}: {
  item: OwnerInboxItem;
  /** Fold a long body (the Overview). */
  compact: boolean;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const kindLabel = useRunKindLabel();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const decides = item.kind === "approval" || item.kind === "charter";
  const schedules: OwnerScheduleInput[] =
    item.kind === "charter" &&
    item.payload &&
    typeof item.payload === "object" &&
    Array.isArray((item.payload as { schedules?: unknown }).schedules)
      ? ((item.payload as { schedules: OwnerScheduleInput[] }).schedules ?? [])
      : [];

  const body = item.body ? (
    <div className="prose prose-sm dark:prose-invert max-w-none px-4 pt-2 text-sm prose-p:my-1.5 prose-pre:bg-secondary prose-pre:text-foreground">
      <ReactMarkdown
        remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
        components={markdownComponents}
        urlTransform={markdownUrlTransform}
      >
        {item.body}
      </ReactMarkdown>
    </div>
  ) : null;

  async function resolve(decision: "approve" | "reject" | "answer" | "dismiss") {
    if (decision === "answer" && !reply.trim()) return;
    setBusy(true);
    try {
      await api.resolveOwnerInbox(item.id, decision, reply.trim() || null);
    } catch (e) {
      toast.error(String(e));
      setBusy(false);
    }
  }

  return (
    <Card asChild className={cn("gap-0 py-0", item.kind === "charter" && "border-info/40")}>
      <article>
        <header className="flex items-center gap-2 px-4 pt-3">
          <Badge variant={item.kind === "charter" ? "info" : "default"}>
            {t(`inbox.kind.${item.kind}`)}
          </Badge>
          <h4 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {item.title}
          </h4>
          <span className="shrink-0 text-xs text-muted-foreground">
            {relativeTime(item.createdAt)}
          </span>
        </header>
        {body && (compact ? <FoldedBody>{body}</FoldedBody> : body)}
        {schedules.length > 0 && (
          <div className="mx-4 mt-3 overflow-hidden rounded-md border border-border bg-background">
            <p className="border-b border-border px-3 py-1.5 text-2xs font-medium text-muted-foreground">
              {t("inbox.charterSchedules")}
            </p>
            <ul className="divide-y divide-border">
              {schedules.map((s, idx) => (
                <li key={idx} className="px-3 py-1.5 text-xs">
                  <div className="flex items-center gap-2">
                    <Badge>{kindLabel(s.check ? "monitor" : s.kind)}</Badge>
                    <span className="min-w-0 truncate text-foreground">{s.name}</span>
                    <span className="ml-auto shrink-0 text-muted-foreground">
                      {s.check
                        ? t("schedule.checks", { when: describeSchedule(s.schedule) })
                        : describeSchedule(s.schedule)}
                    </span>
                  </div>
                  {/* It runs unattended, so approving means having seen it. */}
                  {s.check && (
                    <code className="mt-1 block whitespace-pre-wrap break-words font-mono text-2xs text-muted-foreground">
                      {s.check}
                    </code>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="px-4 pb-3 pt-3">
          <Textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder={decides ? t("inbox.notePlaceholder") : t("inbox.answerPlaceholder")}
            className="min-h-14 resize-none text-sm"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {decides ? (
              <>
                <Button size="sm" className="gap-1.5" disabled={busy} onClick={() => resolve("approve")}>
                  <Check className="size-3.5" />
                  {item.kind === "charter" ? t("inbox.approveCharter") : t("inbox.approve")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1.5"
                  disabled={busy}
                  onClick={() => resolve("reject")}
                >
                  <X className="size-3.5" />
                  {item.kind === "charter" ? t("inbox.requestChanges") : t("inbox.reject")}
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                className="gap-1.5"
                disabled={busy || !reply.trim()}
                onClick={() => resolve("answer")}
              >
                {t("inbox.send")}
              </Button>
            )}
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => resolve("dismiss")}>
              {t("inbox.dismiss")}
            </Button>
            {item.conversationId && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onOpenConversation(item.conversationId!)}
                className="ml-auto text-muted-foreground"
              >
                <MessageSquare className="size-3.5" />
                {t("inbox.openRun")}
              </Button>
            )}
          </div>
        </div>
      </article>
    </Card>
  );
}
