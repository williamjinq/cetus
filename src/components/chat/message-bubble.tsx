"use client";
import { useMemo } from "react";
import {
  StartedThreadCard,
  ThreadReportCard,
  reportFromText,
} from "@/components/threads/thread-cards";
import { STARTED_NOTE_TYPE } from "@/lib/coordinator";
import { ArrowLeftRight, CornerDownRight, RotateCw } from "lucide-react";
import type { RenderedBlock, RenderedMessage } from "@/lib/types";
import { useMessage } from "@/lib/chat-store";
import { BACKENDS } from "./backend-picker";
import { VisionCard } from "./vision-card";
import { BashCard } from "./bash-card";
import { AnswerBlock, MessageActions } from "./message-blocks";
import { messageHoverProps } from "./hover-owner";
import {
  continuationNoticeKind,
  type ContinuationNoticeKind,
} from "@/lib/continuation-prompts";
import { cn } from "@/lib/utils";
import { useDisclosure } from "@/lib/disclosure";
import { splitLeadingQuote } from "@/lib/user-quote";
import { useTranslation } from "@/lib/i18n";
import { SessionCard } from "@/components/threads/session-card";
import { useSessionTimeline } from "@/components/threads/session-timeline";

interface Props {
  /** Subscription mode: re-renders only when the message at this key changes. */
  convId?: string | null;
  messageKey?: string;
  /** Legacy direct-prop mode (used by callers that already hold the message). */
  message?: RenderedMessage;
  /** Copy this conversation through this message into a new conversation. */
  onFork?: () => void;
  onQuoteClick?: (quote: string) => void;
}

/** Renders a single non-assistant message — user input or a custom extension
 *  breadcrumb. Assistant turns are rendered (and grouped) by AssistantGroup, so
 *  they never reach this component. */
export function MessageBubble({
  convId,
  messageKey,
  message: directMessage,
  onFork,
  onQuoteClick,
}: Props) {
  // Pull from the store when we got a key — fine-grained re-renders during
  // streaming. Otherwise fall through to whatever the caller passed in.
  const subscribed = useMessage(convId, messageKey ?? "");
  const message = directMessage ?? subscribed;
  if (!message) return null;
  return (
    <MessageBubbleView
      message={message}
      foldId={convId && messageKey ? `${convId}:user:${messageKey}` : undefined}
      onFork={onFork}
      onQuoteClick={onQuoteClick}
    />
  );
}

/** Concatenate a message's text blocks (markdown source) for the clipboard. */
function messageText(message: RenderedMessage): string {
  return message.blocks
    .filter((b): b is Extract<RenderedBlock, { kind: "text" }> => b.kind === "text")
    .map((b) => b.text)
    .join("\n\n")
    .trim();
}

function MessageBubbleView({
  message,
  foldId,
  onFork,
  onQuoteClick,
}: {
  message: RenderedMessage;
  /** Stable disclosure id for a long prompt's fold (survives virtualization). */
  foldId?: string;
  onFork?: () => void;
  onQuoteClick?: (quote: string) => void;
}) {
  const { t } = useTranslation("chat");
  const timeline = useSessionTimeline();
  const isUser = message.role === "user";
  // Continuations Cetus dispatched on the user's behalf (auto-retry after a
  // transient provider error, resume after an app restart) are user-role rows
  // in the transcript, but showing them as user bubbles reads like the user
  // typed them. Render a centered system notice instead.
  const continuation =
    isUser && message.blocks.length === 1 && message.blocks[0].kind === "text"
      ? continuationNoticeKind(message.blocks[0].text)
      : null;
  if (continuation) return <ContinuationNotice kind={continuation} />;
  // A thread report in a coordinator's transcript: a message (a turn Cetus
  // asked for, which it answers) or a note (a thread the user started
  // directly from Cetus's composer, or a turn they asked for themselves).
  const noteBlock =
    message.role === "custom"
      ? message.blocks.find((b) => b.kind === "custom" && b.customType === STARTED_NOTE_TYPE)
      : undefined;
  const isNote = !!noteBlock;
  const report =
    noteBlock?.kind === "custom"
      ? reportFromText(noteBlock.text)
      : isUser && message.blocks.length === 1 && message.blocks[0].kind === "text"
        ? reportFromText(message.blocks[0].text)
        : null;
  // In the Threads timeline a message sent straight to a runtime reads like
  // every other session there: the prompt on the right, the session's live
  // card on the left. That card shows every later turn, so the notes on them
  // add nothing.
  const reportConv = report?.id ? timeline?.conversation(report.id) : undefined;
  if (report && reportConv && (report.status === "started" || isNote))
    return report.status === "started" ? (
      <div className="py-5">
        <SessionCard conversation={reportConv} prompt={report.body} />
      </div>
    ) : null;
  if (report)
    return report.status === "started" ? (
      <div className="flex w-full justify-end py-2">
        <StartedThreadCard report={report} />
      </div>
    ) : (
      <div className="flex w-full justify-start py-2">
        <ThreadReportCard report={report} />
      </div>
    );
  // A user message that leads with a `>` blockquote was composed via "Add to
  // chat": lift the quote back out and show it as a ChatGPT-style header above
  // the bubble instead of raw `> ` lines inside it.
  const quoteSplit = isUser ? splitUserQuote(message.blocks) : null;
  const blocks = quoteSplit?.blocks ?? message.blocks;

  // Custom messages (e.g. vision_describe) sit center-aligned and unstyled —
  // they're extension breadcrumbs, not a participant in the conversation. The
  // vision_describe breadcrumb shows what the vision model saw on the user's
  // behalf, so align it left with the assistant.
  if (message.role === "custom") {
    // The runtime-switch audit marker renders as a full-width divider, not a
    // card — it separates "what ran on the old runtime" from what follows.
    const runtimeSwitch = message.blocks.find(
      (b) => b.kind === "custom" && b.customType === "runtime_switch",
    );
    if (runtimeSwitch && runtimeSwitch.kind === "custom") {
      return (
        <RuntimeSwitchDivider text={runtimeSwitch.text} details={runtimeSwitch.details} />
      );
    }
    return (
      <div className="flex w-full justify-start py-2">
        <div className="flex w-full max-w-[88%] flex-col gap-2 items-start">
          {message.blocks.map((b, i) => {
            if (b.kind !== "custom") return null;
            if (b.customType === "vision_describe")
              return <VisionCard key={i} text={b.text} details={b.details} />;
            if (b.customType === "bash_exec")
              return <BashCard key={i} command={b.text} details={b.details} />;
            return null;
          })}
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn("flex w-full gap-3 py-2.5", isUser ? "justify-end" : "justify-start")}
      data-testid={`message-${message.role}`}
    >
      <div
        data-message-hover-target
        {...messageHoverProps}
        className={cn(
          "flex min-w-0 max-w-[88%] flex-col gap-2",
          isUser ? "items-end" : "items-start",
        )}
      >
        {quoteSplit && (
          <button
            type="button"
            data-quote-link
            onClick={() => onQuoteClick?.(quoteSplit.quote)}
            disabled={!onQuoteClick}
            title={t("quote.goToSource")}
            aria-label={t("quote.goToSource")}
            className="flex max-w-[min(100%,32rem)] items-start gap-1.5 rounded px-1 text-left text-md leading-relaxed text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default"
          >
            <CornerDownRight className="mt-1 size-3.5 shrink-0 opacity-70" />
            <span className="line-clamp-2 min-w-0 break-words">
              {quoteSplit.quote.replace(/\s+/g, " ").trim()}
            </span>
          </button>
        )}
        {blocks.length > 0 &&
          (isUser ? (
            <UserBubble blocks={blocks} foldId={foldId} />
          ) : (
            <div className="flex min-w-0 w-fit max-w-full flex-col gap-2">
              {blocks.map((b, i) => (
                <AnswerBlock key={i} block={b} isUser={false} />
              ))}
            </div>
          ))}
        <MessageActions
          getText={() => messageText(message)}
          hasText={message.blocks.some((b) => b.kind === "text" && b.text.trim().length > 0)}
          createdAt={message.createdAt}
          isUser={isUser}
          onFork={onFork}
        />
      </div>
    </div>
  );
}

// A prompt past either bound folds behind "Show more" so a long paste does not
// push the reply off screen. A text heuristic, not a measurement: no layout
// read per row in the virtualized list.
const FOLD_LINES = 14;
const FOLD_CHARS = 1400;

function shouldFold(blocks: RenderedBlock[]): boolean {
  let chars = 0;
  let lines = 0;
  for (const b of blocks) {
    if (b.kind !== "text") continue;
    chars += b.text.length;
    if (chars > FOLD_CHARS) return true;
    for (let i = b.text.indexOf("\n"); i !== -1; i = b.text.indexOf("\n", i + 1)) {
      if (++lines >= FOLD_LINES) return true;
    }
    lines++;
  }
  return false;
}

/** The user's prompt bubble. Long prompts fold to a fixed height with a fade;
 *  the toggle state is keyed so it survives the row unmounting. */
function UserBubble({ blocks, foldId }: { blocks: RenderedBlock[]; foldId?: string }) {
  const { t } = useTranslation("chat");
  const [expanded, toggle] = useDisclosure(foldId);
  const foldable = useMemo(() => shouldFold(blocks), [blocks]);
  const folded = foldable && !expanded;
  return (
    <>
      <div
        className={cn(
          "flex min-w-0 w-fit max-w-full flex-col gap-2 rounded-xl bg-foreground/[0.06] px-3.5 py-2 ring-1 ring-inset ring-foreground/[0.04] dark:bg-foreground/[0.09] dark:ring-foreground/[0.06]",
          folded && "max-h-[20rem] overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]",
        )}
      >
        {blocks.map((b, i) => (
          <AnswerBlock key={i} block={b} isUser />
        ))}
      </div>
      {foldable && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={expanded}
          className="-mt-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? t("bubble.showLess") : t("bubble.showMore")}
        </button>
      )}
    </>
  );
}

/** Split a leading `>` blockquote (the "Add to chat" wire format) off a user
 *  message's first text block. Returns the quote plus the blocks with the
 *  quote removed, or null when the message doesn't start with a blockquote. */
function splitUserQuote(
  blocks: RenderedBlock[],
): { quote: string; blocks: RenderedBlock[] } | null {
  const idx = blocks.findIndex((b) => b.kind === "text");
  if (idx === -1) return null;
  const block = blocks[idx];
  if (block.kind !== "text") return null;
  const split = splitLeadingQuote(block.text);
  if (!split) return null;
  const { quote, text: rest } = split;
  const next = blocks.slice();
  if (rest) next[idx] = { ...block, text: rest };
  else next.splice(idx, 1);
  return { quote, blocks: next };
}

/** Display label for a backend id carried by a runtime_switch marker. */
function backendLabel(id: unknown): string | null {
  if (typeof id !== "string" || !id) return null;
  return BACKENDS.find((b) => b.id === id)?.label ?? id;
}

/** A continuation Cetus dispatched on the user's behalf, rendered as a
 *  centered divider notice (like the runtime-switch marker) instead of a user
 *  bubble — the prompt text itself is agent-facing, not something the user
 *  said. */
function ContinuationNotice({ kind }: { kind: ContinuationNoticeKind }) {
  const { t } = useTranslation("chat");
  const label =
    kind === "autoRetry" ? t("bubble.autoRetry") : t("bubble.interruptedResume");
  return (
    <div className="flex w-full items-center gap-3 py-3" data-testid="continuation-notice">
      <div className="h-px flex-1 bg-border/60" />
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <RotateCw className="size-3 opacity-70" />
        {label}
      </span>
      <div className="h-px flex-1 bg-border/60" />
    </div>
  );
}

/** The runtime-switch audit marker: a centered divider ("Codex → Claude Code")
 *  making the provider change explicit in the transcript — context above ran on
 *  the old runtime, everything below runs on the new one. */
function RuntimeSwitchDivider({ text, details }: { text: string; details?: unknown }) {
  const { t } = useTranslation("chat");
  const d = (details ?? {}) as { from?: unknown; to?: unknown };
  const from = backendLabel(d.from);
  const to = backendLabel(d.to);
  const label = from && to ? `${from} → ${to}` : text;
  return (
    <div className="flex w-full items-center gap-3 py-3" data-testid="runtime-switch">
      <div className="h-px flex-1 bg-border/60" />
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ArrowLeftRight className="size-3 opacity-70" />
        {t("bubble.runtimeSwitch")} {label}
      </span>
      <div className="h-px flex-1 bg-border/60" />
    </div>
  );
}
