"use client";
// What owners need from the human. Approvals and the charter get
// Approve / Reject; questions and blockers get an answer box. Every decision
// is handed to the owner, which starts a run to act on it.

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, MessageSquare, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { describeSchedule } from "@/lib/automation";
import { useTranslation } from "@/lib/i18n";
import { markdownComponents, markdownUrlTransform } from "@/lib/markdown";
import { cn } from "@/lib/utils";
import type { OwnerInboxItem, OwnerScheduleInput } from "@/lib/types";
import { relativeTime, useRunKindLabel } from "./owner-status";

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
    <div className="grid gap-5">
      {open.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-5 text-sm text-muted-foreground">
          {t("inbox.empty")}
        </p>
      ) : (
        <div className="grid gap-3">
          {open.map((i) => (
            <OpenItem key={i.id} item={i} onOpenConversation={onOpenConversation} />
          ))}
        </div>
      )}
      {done.length > 0 && (
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t("inbox.resolved")}
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {done.map((i) => (
              <li key={i.id} className="flex items-start gap-3 px-4 py-2.5 text-sm">
                <span className="w-24 shrink-0 text-xs text-muted-foreground">
                  {t(`inbox.status.${i.status}`)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-foreground/90">{i.title}</span>
                  {i.response && (
                    <span className="block truncate text-xs text-muted-foreground">
                      “{i.response}”
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {i.deliveredAt ? t("inbox.delivered") : t("inbox.pending")}
                </span>
              </li>
            ))}
          </ul>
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
    <article
      className={cn(
        "rounded-lg border bg-card",
        item.kind === "charter" ? "border-sky-500/40" : "border-border",
      )}
    >
      <header className="flex items-center gap-2 px-4 pt-3">
        <span className="rounded border border-border px-1.5 text-[11px] text-muted-foreground">
          {t(`inbox.kind.${item.kind}`)}
        </span>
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
        <div className="mx-4 mt-3 rounded-md border border-border">
          <p className="border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
            {t("inbox.charterSchedules")}
          </p>
          <ul className="divide-y divide-border">
            {schedules.map((s, idx) => (
              <li key={idx} className="flex items-center gap-2 px-3 py-1.5 text-xs">
                <span className="rounded border border-border px-1 text-[11px] text-muted-foreground">
                  {kindLabel(s.kind)}
                </span>
                <span className="text-foreground">{s.name}</span>
                <span className="ml-auto text-muted-foreground">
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
            <button
              type="button"
              onClick={() => onOpenConversation(item.conversationId!)}
              className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <MessageSquare className="size-3.5" />
              {t("inbox.openRun")}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
