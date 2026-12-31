"use client";
// Shared, hook-bearing renderers for the pieces of a conversation turn. Pulled
// out of message-bubble.tsx so both a single bubble (user / custom) and a
// grouped assistant turn (assistant-turn.tsx) render text, attachments, and the
// hover toolbar identically.
import { isValidElement, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import hljs from "highlight.js/lib/common";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkCjkFriendly from "remark-cjk-friendly";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import {
  markdownComponents,
  markdownUrlTransform,
  LinkifiedText,
  healStreamingInline,
  normalizeCodexCitations,
  normalizeMath,
  stripDanglingCodexCitation,
  KATEX_OPTIONS,
  REMARK_MATH_OPTIONS,
  remarkTrimAutolinkCjk,
} from "@/lib/markdown";
import { Check, Copy, CornerUpLeft, FileText, GitFork } from "lucide-react";
import { invoke } from "@/lib/host/core";
import type { RenderedBlock } from "@/lib/types";
import { ArtifactView } from "./artifact-view";
import { ContextCard } from "./context-card";
import { DiagramBlock, MarkdownStreamingContext, detectDiagramLanguage } from "./diagram-block";
import { artifactsFromDetails, formatBytes } from "@/lib/artifact";
import { findMentionSpans } from "@/lib/mentions";
import { formatTimeHM, formatFullDateTime } from "@/lib/format";
import { ImageLightbox } from "@/components/chat/image-lightbox";
import { cn } from "@/lib/utils";
import { HLJS_THEME_CLASS } from "@/lib/highlight";
import { useTranslation } from "@/lib/i18n";
import { ThreadToolCard, threadCardInfo } from "@/components/threads/thread-cards";

const PROSE_CLASS = cn(
  // prose-sm pins the container to 14px; the `!` lets the app's chat-body
  // token (text-chat, the "Message font size") win. Everything prose sizes in
  // em follows it. text-chat's line-height resolves through --tw-leading, so
  // the leading utility still sets the reading rhythm under the `!`.
  "prose prose-sm dark:prose-invert max-w-none text-chat! leading-[1.65]",
  // The prose box itself must never become the horizontal scroller: doing so
  // puts a bar under an otherwise ordinary reply whenever any one descendant
  // is slightly too wide. Wide content gets its own scroller below instead.
  "min-w-0 max-w-full overflow-x-hidden break-words",
  "[&_pre]:scrollbar-slim [&_pre]:max-w-full [&_pre]:overflow-x-auto",
  "[&_.katex-display]:scrollbar-slim [&_.katex-display]:max-w-full [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden",
  // Block rhythm: a little more air than typography's prose-sm between
  // paragraphs/lists so long answers don't read as one slab, tighter list items.
  "prose-p:my-[0.7em] prose-ul:my-[0.7em] prose-ol:my-[0.7em] prose-pre:my-[0.8em]",
  "prose-li:my-[0.25em] [&_li>p]:my-[0.25em]",
  // Headings: chat-sized, not document-sized. prose-sm's h1 is 2.14em, which
  // renders a `# Title` louder than the page headline.
  "prose-headings:font-semibold prose-headings:leading-[1.3] prose-headings:tracking-[-0.01em] prose-headings:mt-[1.4em] prose-headings:mb-[0.5em]",
  "prose-h1:text-[1.25em] prose-h2:text-[1.125em] prose-h3:text-[1em] prose-h4:text-[0.9375em] prose-h5:text-[0.9375em] prose-h6:text-[0.875em] prose-h6:text-muted-foreground",
  // The prose-p/heading utilities above override the plugin's built-in
  // first/last-child margin trimming, leaving stray outer margins that stack
  // on the parent's gap (e.g. extra space under the folded activity line).
  // Re-trim so the bubble's spacing is owned by the layout gap alone.
  "[&>*:first-child]:mt-0 [&>*:last-child]:mb-0",
  // Inline code: a quiet chip at normal weight (typography bolds every
  // `identifier`). Scoped to :not(pre) so fenced code keeps its own frame.
  "prose-code:font-normal prose-code:before:content-none prose-code:after:content-none",
  "[&_:not(pre)>code]:rounded-[0.3em] [&_:not(pre)>code]:border [&_:not(pre)>code]:border-foreground/[0.07] [&_:not(pre)>code]:bg-foreground/[0.06] [&_:not(pre)>code]:px-[0.35em] [&_:not(pre)>code]:py-[0.1em] [&_:not(pre)>code]:text-[0.86em] [&_:not(pre)>code]:[box-decoration-break:clone]",
  "[&_pre_code]:border-0 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_a_code]:text-inherit",
  // Only the diagram's source view still uses a prose <pre>; fenced code
  // renders its own not-prose frame (CopyablePreInner).
  "prose-pre:bg-secondary prose-pre:text-foreground",
  // Blockquotes: a plain rail, no injected curly quotes or italics.
  "prose-blockquote:my-[0.8em] prose-blockquote:not-italic prose-blockquote:font-normal prose-blockquote:border-l-2 prose-blockquote:border-foreground/20 prose-blockquote:pl-3.5 prose-blockquote:text-muted-foreground",
  "[&_blockquote_p]:before:content-none [&_blockquote_p]:after:content-none",
  // Links stay foreground-colored; the brand purple lives in the underline.
  "prose-a:font-normal prose-a:underline prose-a:decoration-1 prose-a:underline-offset-[0.22em] prose-a:decoration-[color:color-mix(in_oklab,var(--brand)_45%,transparent)] prose-a:transition-colors prose-a:hover:decoration-[color:var(--brand)]",
  // Tables: one step under body size, quiet headers, row separators only and
  // flush outer columns. ScrollableTable owns horizontal overflow.
  "[&_table]:text-[0.93em] prose-th:text-[1em] prose-td:text-[1em] prose-th:font-medium prose-th:text-muted-foreground prose-th:py-2 prose-td:py-2 prose-td:align-top",
  "[&_:is(th,td)]:min-w-[4.5rem] [&_:is(th,td):first-child]:pl-0 [&_:is(th,td):last-child]:pr-0 prose-tr:border-border/50",
  "[&_td_code]:text-[0.95em] [&_th_code]:text-[0.95em]",
);

/** Streaming caret: hung off the last text node of the reply as a pseudo
 *  element so it sits inline at the end of the final line instead of dropping
 *  below the block-level markdown root. The split prefix/tail fragments render
 *  as siblings, so `:last-child` is always the true tail. Pulse is gated on
 *  motion-safe. */
const CARET_CLASS = cn(
  "[&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:content-[''] [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:ml-0.5 [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:inline-block [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:h-[1em] [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:w-[0.45em] [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:translate-y-[0.15em] [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:rounded-[1px] [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:bg-current [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:opacity-70 [&>:is(p,h1,h2,h3,h4,h5,h6):last-child]:motion-safe:after:animate-pulse",
  "[&>:is(ul,ol):last-child>li:last-child]:after:content-[''] [&>:is(ul,ol):last-child>li:last-child]:after:ml-0.5 [&>:is(ul,ol):last-child>li:last-child]:after:inline-block [&>:is(ul,ol):last-child>li:last-child]:after:h-[1em] [&>:is(ul,ol):last-child>li:last-child]:after:w-[0.45em] [&>:is(ul,ol):last-child>li:last-child]:after:translate-y-[0.15em] [&>:is(ul,ol):last-child>li:last-child]:after:rounded-[1px] [&>:is(ul,ol):last-child>li:last-child]:after:bg-current [&>:is(ul,ol):last-child>li:last-child]:after:opacity-70 [&>:is(ul,ol):last-child>li:last-child]:motion-safe:after:animate-pulse",
);
const STREAMING_PROSE_CLASS = cn(PROSE_CLASS, CARET_CLASS);

/** Fenced code blocks get their own copy action. Keep this renderer local to
 * assistant chat markdown: other shared Markdown surfaces have denser layouts
 * where an overlaid action would need separate treatment. */
function CopyablePre({
  children,
  node: _node,
  ...props
}: React.ComponentProps<"pre"> & { node?: unknown }) {
  const fence = fenceOf(children);
  const diagram = fence ? detectDiagramLanguage(fence.language, fence.source) : null;
  if (diagram) {
    return (
      <DiagramBlock
        source={fence!.source}
        language={diagram}
        code={<pre {...props}>{children}</pre>}
      />
    );
  }
  return (
    <CopyablePreInner {...props} language={fence?.language ?? null} source={fence?.source ?? null}>
      {children}
    </CopyablePreInner>
  );
}

/** Language tag and raw text of a fenced block, read off the <code> child
 *  react-markdown produces. Null for anything that is not that exact shape. */
function fenceOf(children: ReactNode): { language: string | null; source: string } | null {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return null;
  const inner = children.props.children;
  const source = Array.isArray(inner)
    ? inner.every((part) => typeof part === "string") ? inner.join("") : null
    : typeof inner === "string" ? inner : null;
  if (source == null) return null;
  const language = /(?:^|\s)language-([\w+-]+)/.exec(children.props.className ?? "")?.[1] ?? null;
  return { language: language?.toLowerCase() ?? null, source: source.replace(/\n$/, "") };
}

// Settled fenced code is highlighted once per (language, source) and cached:
// virtualized rows remount as they scroll back into view, and a settled reply
// re-renders as one tree when streaming ends — neither should re-run hljs.
const HIGHLIGHT_CACHE_LIMIT = 200;
// Beyond this, highlighting costs more than it gives; show plain text.
const HIGHLIGHT_MAX_CHARS = 40_000;
// Also bounded by total cached source size: 200 near-limit blocks would
// otherwise pin tens of MB of keys + HTML for the session.
const HIGHLIGHT_CACHE_MAX_CHARS = 1_500_000;
const highlightCache = new Map<string, string | null>();
let highlightCacheChars = 0;

// Fence tags hljs's common bundle doesn't alias on its own.
const FENCE_ALIASES: Record<string, string> = { tsx: "typescript", jsx: "javascript", zsh: "bash", console: "bash", jsonc: "json", vue: "xml", svelte: "xml" };

function highlightFence(source: string, fenceLanguage: string): string | null {
  const language = FENCE_ALIASES[fenceLanguage] ?? fenceLanguage;
  const key = `${language}\u0000${source}`;
  const hit = highlightCache.get(key);
  if (hit !== undefined) {
    // Refresh recency (Map keeps insertion order).
    highlightCache.delete(key);
    highlightCache.set(key, hit);
    return hit;
  }
  let html: string | null = null;
  // Only languages hljs knows: no highlightAuto for fences, which guesses
  // wrong colors on prose-like blocks and costs a full multi-grammar pass.
  if (source.length <= HIGHLIGHT_MAX_CHARS && hljs.getLanguage(language)) {
    try {
      html = hljs.highlight(source, { language, ignoreIllegals: true }).value;
    } catch {
      html = null;
    }
  }
  highlightCache.set(key, html);
  highlightCacheChars += key.length + (html?.length ?? 0);
  while (highlightCache.size > HIGHLIGHT_CACHE_LIMIT || (highlightCacheChars > HIGHLIGHT_CACHE_MAX_CHARS && highlightCache.size > 1)) {
    const oldest = highlightCache.keys().next().value;
    if (oldest === undefined) break;
    highlightCacheChars -= oldest.length + (highlightCache.get(oldest)?.length ?? 0);
    highlightCache.delete(oldest);
  }
  return html;
}

function CopyablePreInner({
  children,
  language,
  source,
  ...props
}: React.ComponentProps<"pre"> & { language: string | null; source: string | null }) {
  const { t } = useTranslation("common");
  const streaming = useContext(MarkdownStreamingContext);
  const preRef = useRef<HTMLPreElement>(null);
  const resetTimerRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(
    () => () => {
      if (resetTimerRef.current != null) window.clearTimeout(resetTimerRef.current);
    },
    [],
  );

  // The streaming tail stays plain text (re-highlighting a growing block per
  // tick is wasted work); it colors in once the reply settles.
  const highlighted = useMemo(
    () => (!streaming && language && source != null ? highlightFence(source, language) : null),
    [streaming, language, source],
  );

  const copy = useCallback(async () => {
    // react-markdown leaves one structural newline at the end of fenced code.
    // Drop only that newline so pasting a shell block does not immediately run it.
    const text = (preRef.current?.textContent ?? "").replace(/\n$/, "");
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (resetTimerRef.current != null) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      console.error("copy code block failed", e);
    }
  }, []);

  const label = copied ? t("action.copied") : t("action.copy");
  const copyButton = (
    <button
      type="button"
      onClick={copy}
      title={label}
      aria-label={label}
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        // Header-less blocks: float over the code and only show on hover, so
        // the button never sits on top of a long first line at rest.
        !language &&
          "fade-layer absolute right-1.5 top-1.5 bg-background/90 opacity-0 transition-[opacity,color,background-color] group-hover/code:opacity-100 focus-visible:opacity-100",
      )}
    >
      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
    </button>
  );
  return (
    <div
      data-language={language ?? undefined}
      className="group/code tactile-card not-prose relative my-[0.8em] min-w-0 max-w-full overflow-hidden rounded-lg border-border/70 bg-muted/50 [--edge:1px] dark:bg-foreground/[0.04]"
    >
      {language && (
        <div className="flex h-8 select-none items-center justify-between gap-2 pl-3 pr-1 font-mono text-2xs text-muted-foreground">
          {/* Label drawn from an attribute (no text node), so ⌘F and text
              selection never pick up the language name. */}
          <span aria-hidden data-lang={language} className="min-w-0 truncate before:content-[attr(data-lang)]" />
          {copyButton}
        </div>
      )}
      <pre
        ref={preRef}
        {...props}
        className={cn(
          "m-0 overflow-x-auto bg-transparent px-3.5 font-mono text-[0.85em] leading-relaxed text-foreground",
          language ? "pb-3 pt-0.5" : "py-3",
          props.className,
        )}
      >
        {highlighted != null ? (
          <code className={cn(HLJS_THEME_CLASS)} dangerouslySetInnerHTML={{ __html: highlighted }} />
        ) : (
          children
        )}
      </pre>
      {!language && copyButton}
    </div>
  );
}

/** Tables need horizontal scrolling, but only around the table itself. A
 * message-level scroller makes the bar appear at the bottom of the entire
 * answer, far away from the content that caused it. */
function ScrollableTable({
  children,
  node: _node,
  ...props
}: React.ComponentProps<"table"> & { node?: unknown }) {
  return (
    <div className="scrollbar-slim my-2 max-w-full overflow-x-auto">
      <table {...props} className={cn("!my-0", props.className)}>
        {children}
      </table>
    </div>
  );
}

/**
 * Keep WebKit's selected block separator from painting the empty remainder of
 * a paragraph row. The paragraph owns a transparent structural selection
 * style; this inline leaf restores the normal highlight behind real text.
 */
function SelectableParagraph({
  children,
  node: _node,
  ...props
}: React.ComponentProps<"p"> & { node?: unknown }) {
  return (
    <p {...props}>
      <span data-chat-selection-text>{children}</span>
    </p>
  );
}

const assistantMarkdownComponents: Components = {
  ...markdownComponents,
  p: SelectableParagraph,
  pre: CopyablePre,
  table: ScrollableTable,
};

/** One parse of a markdown fragment. Memoized on the source string so an
 *  unchanged fragment (e.g. the frozen prefix of a streaming reply, or a prior
 *  bubble when a new message is appended) is never re-parsed — parsing is the
 *  expensive part (remark-gfm + remark-math + rehype-katex). */
const RawMarkdown = memo(function RawMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[[remarkGfm, { singleTilde: false }], [remarkMath, REMARK_MATH_OPTIONS], remarkCjkFriendly, remarkTrimAutolinkCjk]}
      rehypePlugins={[[rehypeKatex, KATEX_OPTIONS]]}
      components={assistantMarkdownComponents}
      urlTransform={markdownUrlTransform}
    >
      {normalizeMath(normalizeCodexCitations(text))}
    </ReactMarkdown>
  );
});

// A block start that a mid-stream split must not cut adjacent to: list item,
// blockquote, or table row. Cutting there would momentarily break the construct
// (restart list numbering, split a table) until the next token arrives.
const UNSAFE_BLOCK = /^\s{0,3}([-*+]|\d+[.)]|>|\|)/;

/** Character offset where the streaming tail should begin: just past the last
 *  block boundary (blank line) that is *safe* to freeze a prefix at — outside
 *  any code fence, and with neither the block above nor the line below being a
 *  list / table / blockquote line. Returns -1 when there is no safe cut, so the
 *  caller renders the whole text as one tree. A settled message always renders
 *  un-split (see TextBlock), so a transient imperfect cut self-heals. */
function safeStreamSplit(text: string): number {
  const lines = text.split("\n");
  const lineStart: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStart.push(offset);
    offset += line.length + 1;
  }
  let cut = -1;
  let inFence = false;
  for (let i = 1; i < lines.length - 1; i++) {
    if (/^\s{0,3}(```|~~~)/.test(lines[i])) {
      inFence = !inFence;
      continue;
    }
    if (inFence || lines[i].trim() !== "") continue; // only blank lines outside fences
    const prev = lines[i - 1];
    const next = lines[i + 1];
    if (prev.trim() === "" || next.trim() === "") continue; // need real content both sides
    if (UNSAFE_BLOCK.test(prev) || UNSAFE_BLOCK.test(next)) continue;
    cut = lineStart[i + 1];
  }
  // Only worth splitting when the frozen head is non-trivial.
  return cut < 64 ? -1 : cut;
}

/** Assistant markdown. While streaming, freeze the settled prefix as its own
 *  memoized parse and only re-parse the growing tail — so a long reply stops
 *  re-parsing its whole body on every throttle tick (the dominant streaming jank
 *  source). Settled messages render as a single tree, so the final output is
 *  always exact. */
const AssistantMarkdown = memo(function AssistantMarkdown({
  text,
  streaming,
}: {
  text: string;
  streaming?: boolean;
}) {
  const cut = useMemo(() => (streaming ? safeStreamSplit(text) : -1), [text, streaming]);
  // Only the tail can hold a half-written `**…`: the cut above is a blank-line
  // block boundary, which emphasis cannot span.
  const tail = useMemo(() => {
    const rest = cut > 0 ? text.slice(cut) : text;
    return streaming ? healStreamingInline(stripDanglingCodexCitation(rest)) : rest;
  }, [text, cut, streaming]);
  return (
    <div
      data-chat-markdown
      data-streaming={streaming ? "" : undefined}
      className={streaming ? STREAMING_PROSE_CLASS : PROSE_CLASS}
    >
      {cut > 0 ? (
        <>
          <RawMarkdown text={text.slice(0, cut)} />
          <MarkdownStreamingContext.Provider value={!!streaming}>
            <RawMarkdown text={tail} />
          </MarkdownStreamingContext.Provider>
        </>
      ) : (
        <MarkdownStreamingContext.Provider value={!!streaming}>
          <RawMarkdown text={tail} />
        </MarkdownStreamingContext.Provider>
      )}
    </div>
  );
});

/** While streaming, the tail bubble's text grows by a few chars per event. Re-
 *  parsing the whole markdown string on every token is O(n) per token → O(n²)
 *  over the message and is the dominant jank source on long replies. Throttle
 *  the value fed to the parser to ~once per `ms` — and since each parse costs
 *  O(current length), stretch the interval as the text grows so the total
 *  parse work per second stays roughly constant instead of scaling with reply
 *  length. The full text is flushed the moment streaming settles, so the final
 *  render is always exact. */
function useThrottledText(text: string, streaming: boolean, ms = 90): string {
  const [display, setDisplay] = useState(text);
  const latestRef = useRef(text);
  const timerRef = useRef<number | null>(null);
  latestRef.current = text;

  useEffect(() => {
    if (!streaming) {
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setDisplay(text);
      return;
    }
    if (timerRef.current == null) {
      // 0 chars → ms; 10k chars → ms+100; capped at 500ms so even a huge
      // reply still visibly ticks twice a second.
      const interval = Math.min(500, ms + latestRef.current.length / 100);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setDisplay(latestRef.current);
      }, interval);
    }
  }, [text, streaming, ms]);

  useEffect(
    () => () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  return streaming ? display : text;
}

/** A single text block. User text is rendered plain (just linkified); assistant
 *  text goes through the memoized, streaming-throttled markdown pipeline. */
export function TextBlock({
  text,
  streaming,
  isUser,
  mentions,
}: {
  text: string;
  streaming?: boolean;
  isUser: boolean;
  /** `@label` tokens in a user prompt to draw as pills. */
  mentions?: string[];
}) {
  const throttled = useThrottledText(text, streaming ?? false);
  return (
    <div className="min-w-0 max-w-full break-words text-chat leading-relaxed">
      {isUser ? (
        // User messages are plain text; markdown rendering is for assistant
        // output where the model emits **bold** / code / lists. We still linkify
        // bare URLs so a pasted link is clickable.
        <div className="whitespace-pre-wrap">
          <MentionedText text={text} labels={mentions} />
        </div>
      ) : (
        <AssistantMarkdown text={throttled} streaming={streaming} />
      )}
    </div>
  );
}

/** User prose with its `@label` mentions drawn as pills; everything between
 *  them is linkified plain text like before. */
function MentionedText({ text, labels }: { text: string; labels?: string[] }) {
  const spans = labels?.length ? findMentionSpans(text, labels) : [];
  if (spans.length === 0) return <LinkifiedText text={text} />;
  const parts: ReactNode[] = [];
  let last = 0;
  spans.forEach((s, i) => {
    if (s.start > last) parts.push(<LinkifiedText key={`t${i}`} text={text.slice(last, s.start)} />);
    parts.push(
      <span
        key={`m${i}`}
        className="rounded-md bg-background/70 px-1 py-0.5 font-medium text-primary ring-1 ring-primary/20 [box-decoration-break:clone] dark:bg-background/40"
      >
        {text.slice(s.start, s.end)}
      </span>,
    );
    last = s.end;
  });
  if (last < text.length) parts.push(<LinkifiedText key="tail" text={text.slice(last)} />);
  return <>{parts}</>;
}

/** An attached image. Renders as a capped thumbnail that opens a full-size,
 *  zoomable view in a dialog on click. */
function ImageBlock({ dataUrl, name }: { dataUrl: string; name?: string }) {
  const { t } = useTranslation("chat");
  const [open, setOpen] = useState(false);
  const label = name ?? t("bubble.attachment");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("bubble.expandImage")}
        className="fade-layer block cursor-zoom-in overflow-hidden rounded-lg border border-border/40 transition-opacity hover:opacity-90"
      >
        <img
          src={dataUrl}
          alt={label}
          className="max-h-72 object-contain"
        />
      </button>
      <ImageLightbox
        src={dataUrl}
        label={label}
        open={open}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

/** Renders a non-process block — the things that are part of the *answer*
 *  (text, images, file chips, rich artifacts) rather than the tool/thinking
 *  activity. `thinking` / `tool_use` blocks are handled by the activity group,
 *  not here.
 *
 *  Memoized on (block, isUser): settled blocks keep their object ref across the
 *  parent group's per-token re-renders, so only the actively-streaming block
 *  actually re-renders. */
export const AnswerBlock = memo(function AnswerBlock({
  block,
  isUser,
}: {
  block: RenderedBlock;
  isUser: boolean;
}) {
  const { t } = useTranslation("chat");
  if (block.kind === "text")
    return (
      <TextBlock
        text={block.text}
        streaming={block.streaming}
        isUser={isUser}
        mentions={block.mentions}
      />
    );
  if (block.kind === "image")
    return <ImageBlock dataUrl={block.dataUrl} name={block.name} />;
  if (block.kind === "file")
    return (
      <button
        type="button"
        onClick={() => invoke("reveal_in_finder", { path: block.path }).catch(console.error)}
        title={t("bubble.revealInFinder", { path: block.path })}
        className={cn(
          "flex max-w-xs items-center gap-2 rounded-lg border px-3 py-2 text-left",
          isUser ? "border-primary/25 bg-primary/10" : "border-border/60 bg-muted/40",
        )}
      >
        <FileText className="size-4 shrink-0 opacity-70" />
        <span className="min-w-0">
          <span className="block truncate text-xs font-medium">{block.name}</span>
          <span className="block text-2xs opacity-70">{formatBytes(block.sizeBytes)}</span>
        </span>
      </button>
    );
  if (block.kind === "tool_use" && threadCardInfo(block)) {
    return <ThreadToolCard block={block} />;
  }
  if (block.kind === "tool_use") {
    const artifacts = block.result ? artifactsFromDetails(block.result.details) : [];
    if (artifacts.length > 0) {
      return (
        <div className="flex w-full flex-col gap-3">
          {artifacts.map((artifact) => (
            <ArtifactView key={artifact.path} artifact={artifact} />
          ))}
        </div>
      );
    }
  }
  // Ambient context the quick launcher attached to this prompt — a compact chip.
  if (block.kind === "custom" && block.customType === "quick_context")
    return <ContextCard inner={block.text} isUser={isUser} />;
  return null;
});

/** Hover toolbar under a turn. */
export function MessageActions({
  getText,
  hasText,
  createdAt,
  isUser,
  onFork,
  onAddToMain,
}: {
  /** Lazily build the clipboard string — only invoked on actual copy, so the
   *  active turn doesn't re-join its whole answer on every streaming token. */
  getText: () => string;
  /** Whether the turn has any copyable text (drives showing the copy button). */
  hasText: boolean;
  createdAt: number;
  isUser: boolean;
  onFork?: () => void;
  /** Side chats: quote this answer into the main chat's composer. */
  onAddToMain?: (text: string) => void;
}) {
  const { t } = useTranslation("chat");
  const [copied, setCopied] = useState(false);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (resetTimerRef.current != null) window.clearTimeout(resetTimerRef.current);
    },
    [],
  );

  const copy = useCallback(async () => {
    const text = getText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (resetTimerRef.current != null) window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = window.setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      console.error("copy failed", e);
    }
  }, [getText]);

  const copyLabel = copied ? t("bubble.copied") : t("bubble.copy");
  return (
    <div
      data-message-actions
      className={cn(
        "flex items-center gap-0.5 transition-opacity",
        // Assistant: pull the first icon's hit area out so the glyph itself
        // lines up with the text edge above.
        isUser ? "justify-end" : "-ml-1 justify-start",
      )}
    >
      {hasText && (
        <button
          type="button"
          onClick={copy}
          title={copyLabel}
          aria-label={copyLabel}
          className={ACTION_BUTTON_CLASS}
        >
          {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
        </button>
      )}
      {onAddToMain && hasText && (
        <button
          type="button"
          onClick={() => onAddToMain(getText())}
          title={t("sideChat.addToMain")}
          aria-label={t("sideChat.addToMain")}
          className={ACTION_BUTTON_CLASS}
        >
          <CornerUpLeft className="size-3.5" />
        </button>
      )}
      {onFork && (
        <button
          type="button"
          onClick={onFork}
          title={t("bubble.fork")}
          aria-label={t("bubble.fork")}
          className={ACTION_BUTTON_CLASS}
        >
          <GitFork className="size-3.5" />
        </button>
      )}
      <MessageTimestamp ts={createdAt} />
    </div>
  );
}

const ACTION_BUTTON_CLASS =
  "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Shows clock time inline and the full date in the browser tooltip. Keep this
 *  node ref-free: virtualized histories detach many timestamps in one commit,
 *  and a compound Radix trigger ref can synchronously enqueue an update for
 *  every detach, eventually tripping React's nested-update guard. */
function MessageTimestamp({ ts }: { ts: number }) {
  return (
    <span
      title={formatFullDateTime(ts)}
      className="cursor-default pl-1 pr-1 text-xs tabular-nums text-muted-foreground/70 transition-colors hover:text-foreground"
    >
      {formatTimeHM(ts)}
    </span>
  );
}
