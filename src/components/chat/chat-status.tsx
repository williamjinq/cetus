"use client";

import { ShimmerText } from "@/components/ui/shimmer-text";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowUp, ListEnd, Pencil, RotateCw, X } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { type QueuedMessage } from "@/components/chat/composer";
import { useChatError } from "@/lib/chat-store";
import { useTranslation } from "@/lib/i18n";

/** Inline failure row pinned to the end of the message list: surfaces a send /
 *  run error right under the last message (rather than in the far-off header)
 *  and offers a Retry that rolls back + reruns the last turn. Self-guards on the
 *  conversation-level error, so it renders nothing on a healthy chat. */
export function MessageError({
  convId,
  onRetry,
  retrying,
}: {
  convId: string | null;
  onRetry?: () => void;
  retrying?: boolean;
}) {
  const { t } = useTranslation("chat");
  const error = useChatError(convId);
  if (!error) return null;
  return (
    <div className="flex w-full justify-start py-3">
      <div className="flex max-w-[88%] items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="break-words">{error}</span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className="inline-flex w-fit items-center gap-1 rounded-md border border-destructive/30 px-2 py-0.5 text-xs font-medium transition-colors hover:bg-destructive/10 disabled:opacity-50"
            >
              {retrying ? (
                <Spinner className="size-3" />
              ) : (
                <RotateCw className="size-3" />
              )}
              {retrying ? t("pane.retrying") : t("pane.retry")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The follow-up queue, in the shelf attached to the composer: messages the user
 *  typed while the agent was mid-run. Each waits for the run to end (then it's
 *  delivered as a new turn), or the user can "Steer now" to inject it into the
 *  current run immediately, or return it to the composer for editing. */
export function QueuedMessages({
  items,
  onSteer,
  onEdit,
  onRemove,
}: {
  items: QueuedMessage[];
  onSteer?: (id: string) => void;
  onEdit?: (id: string) => void;
  onRemove?: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="max-h-40 divide-y divide-border/60 overflow-y-auto">
      {items.map((m) => (
        <QueuedMessageRow
          key={m.id}
          item={m}
          onSteer={onSteer}
          onEdit={onEdit}
          onRemove={onRemove}
        />
      ))}
    </div>
  );
}

function QueuedMessageRow({
  item,
  onSteer,
  onEdit,
  onRemove,
}: {
  item: QueuedMessage;
  onSteer?: (id: string) => void;
  onEdit?: (id: string) => void;
  onRemove?: (id: string) => void;
}) {
  const { t } = useTranslation("chat");
  const label =
    item.text.trim() ||
    (item.attachments.length
      ? t("pane.attachmentCount", { count: item.attachments.length })
      : t("pane.emptyMessage"));

  return (
    <div className="flex min-h-8 items-center gap-2 px-3 py-1 text-xs">
      <span title={t("pane.queued")} className="shrink-0 text-muted-foreground">
        <ListEnd aria-hidden className="size-3.5" />
        <span className="sr-only">{t("pane.queued")}</span>
      </span>
      <span className="min-w-0 flex-1 truncate text-foreground/80">
        {label}
      </span>
      {onEdit && (
        <button
          type="button"
          onClick={() => onEdit(item.id)}
          title={t("pane.editQueued")}
          aria-label={t("pane.editQueued")}
          className="shrink-0 rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Pencil className="size-3" />
        </button>
      )}
      {onSteer && (
        <button
          type="button"
          onClick={() => onSteer(item.id)}
          title={t("pane.steerTooltip")}
          className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-primary transition-colors hover:bg-primary/10"
        >
          <ArrowUp className="size-3" />
          {t("pane.steerNow")}
        </button>
      )}
      <button
        type="button"
        onClick={() => onRemove?.(item.id)}
        aria-label={t("pane.removeFromQueue")}
        className="shrink-0 rounded-md p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/** Live "the agent is working" line: a braille spinner plus "Working for
 *  <elapsed>". The only progress cue while a turn runs — the steps themselves stay
 *  folded behind the activity summary above it. The spinner sits in the same
 *  size-3.5 / gap-2.5 slot as the activity row's wrench so the text lines up. */
export function WorkingIndicator({ startedAt }: { startedAt: number }) {
  const { t } = useTranslation("chat");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  const elapsed = s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return (
    <div role="status" className="flex items-center gap-2.5 py-0.5 text-sm text-muted-foreground">
      <span
        aria-hidden
        className="flex size-3.5 shrink-0 items-center justify-center font-mono text-[15px] leading-none animate-working-braille"
      />
      {/* The shimmer keeps the line visibly alive between 1s ticks; reduced
          motion gets plain muted text. */}
      <ShimmerText className="tabular-nums">{t("status.workingFor", { elapsed })}</ShimmerText>
    </div>
  );
}

/** Shown between the user's send and the first message_start event so the
 *  conversation doesn't feel like it's hanging. For CLI backends
 *  (claude-code / codex) this covers the whole process boot — message_start is
 *  deferred until real content streams. */
export function ThinkingPlaceholder({ startedAt }: { startedAt?: number }) {
  const [mountedAt] = useState(() => Date.now());
  return (
    <div className="flex w-full justify-start py-3">
      <div className="flex max-w-[88%] flex-col gap-2.5 items-start">
        <WorkingIndicator startedAt={startedAt ?? mountedAt} />
      </div>
    </div>
  );
}
