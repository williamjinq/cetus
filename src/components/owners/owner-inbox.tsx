"use client";
// What owners need from the human. Approvals and the charter get
// Approve / Reject; questions and blockers get an answer box. Every decision
// is handed to the owner, which starts a run to act on it.

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, MessageSquare, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { describeSchedule } from "@/lib/automation";
import { useTranslation } from "@/lib/i18n";
import { markdownComponents, markdownUrlTransform } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import type { OwnerInboxItem, OwnerScheduleInput } from "@/lib/types";
import { EmptyNote, relativeTime, SectionLabel, useRunKindLabel } from "./owner-status";

export function OwnerInbox({
  items,
  onOpenConversation,
}: {
  items: OwnerInboxItem[];
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("owners");
  const open = items.filter((i) => i.status === "open");
  const done = items.filter((i) => i.status !== "open").slice(0, 20);
  return (
    <div className="grid grid-cols-1 gap-6">
      {open.length === 0 ? (
        <EmptyNote>{t("inbox.empty")}</EmptyNote>
      ) : (
        <div className="grid grid-cols-1 gap-3">
          {open.map((i) => (
            <OpenItem key={i.id} item={i} onOpenConversation={onOpenConversation} />
          ))}
        </div>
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

function OpenItem({
  item,
  onOpenConversation,
}: {
  item: OwnerInboxItem;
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
        {item.body && (
          <div className="prose prose-sm dark:prose-invert max-w-none px-4 pt-2 text-sm prose-p:my-1.5 prose-pre:bg-secondary prose-pre:text-foreground">
            <ReactMarkdown
              remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
              components={markdownComponents}
              urlTransform={markdownUrlTransform}
            >
              {item.body}
            </ReactMarkdown>
          </div>
        )}
        {schedules.length > 0 && (
          <div className="mx-4 mt-3 overflow-hidden rounded-md border border-border bg-background">
            <p className="border-b border-border px-3 py-1.5 text-2xs font-medium text-muted-foreground">
              {t("inbox.charterSchedules")}
            </p>
            <ul className="divide-y divide-border">
              {schedules.map((s, idx) => (
                <li key={idx} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                  <Badge>{kindLabel(s.kind)}</Badge>
                  <span className="min-w-0 truncate text-foreground">{s.name}</span>
                  <span className="ml-auto shrink-0 text-muted-foreground">
                    {describeSchedule(s.schedule)}
                  </span>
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
