"use client";
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { elementScroll, observeElementOffset, useVirtualizer, type VirtualItem, type Virtualizer } from "@tanstack/react-virtual";

export interface ChatListSnapshot {
  scrollTop: number;
  measurements: VirtualItem[];
}
export interface ChatListHandle {
  scrollToIndex: (target: { index: number | "LAST"; align?: "start" | "center" | "end" }) => void;
  getState: (receive: (state: ChatListSnapshot) => void) => void;
  cancelScroll: () => void;
}

/** The virtualizer's scroll-idle callback reports the offset of the last scroll
 *  event. A row measured since then has moved scrollTop, and going back to the
 *  old offset would drop that correction from the next one, so read it live. */
function observeLiveOffset(
  instance: Virtualizer<HTMLDivElement, HTMLDivElement>,
  report: (offset: number, isScrolling: boolean) => void,
) {
  return observeElementOffset(instance, (offset, isScrolling) =>
    report(isScrolling ? offset : instance.scrollElement?.scrollTop ?? offset, isScrolling));
}

/** Content whose height settles after its row was measured. */
const LATE_MEDIA = "img, [data-late-height]";
/** The reading line sits one line of text below the list's top edge: media that
 *  close to it has nothing readable above, only the text it would push away. */
const READING_LINE_PX = 24;

/** How much of a row's resize came from media above the reading line. `whole`
 *  means all of it did. Reads the live layout, so call it while the row's
 *  resize is being handled; `heights` keeps each element's last height. */
function lateGrowthAbove(
  row: HTMLElement, line: number, movingUp: boolean, heights: WeakMap<Element, number>,
): { above: number; whole: boolean } {
  let above = 0;
  let whole = true;
  for (const element of row.querySelectorAll(LATE_MEDIA)) {
    const { top, height } = element.getBoundingClientRect();
    const previous = heights.get(element);
    heights.set(element, height);
    if (previous === undefined || previous === height) continue;
    // Media crossing the line keeps the edge the reader came from.
    if (top + previous <= line || (movingUp && top < line)) above += height - previous;
    else whole = false;
  }
  return { above, whole };
}

/** Variable-height virtualization only. Tail following belongs to the chat's
 * intent controller, and measurement corrections only anchor rows ABOVE the
 * viewport. Growing an answer below the reader must never move scrollTop. */
export function ChatVirtualList<T>({
  ref, data, itemContent, itemKey, scrollerRef, initialState, onRangeChange,
  onBottomChange, onHeightChange, className,
}: {
  ref?: Ref<ChatListHandle>;
  data: T[];
  itemContent: (index: number, item: T) => ReactNode;
  itemKey: (index: number, item: T) => string;
  scrollerRef: (element: HTMLElement | null) => void;
  initialState?: ChatListSnapshot;
  onRangeChange: (startIndex: number) => void;
  onBottomChange: (atBottom: boolean) => void;
  onHeightChange: () => void;
  className?: string;
}) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const seekAllowed = useRef(true);
  // The reader's own direction. The virtualizer's also counts its measurement
  // corrections, so one large correction reads as scrolling down, and it clears
  // 150ms after the last scroll event, before a slow row may be measured.
  const movingUp = useRef(false);
  const lastTop = useRef(0);
  const mediaHeights = useRef(new WeakMap<Element, number>());
  const lastTotal = useRef(-1);
  const bottomUpdate = useRef<(() => void) | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const endSpacerRef = useRef<HTMLDivElement>(null);
  const onHeightChangeRef = useRef(onHeightChange);
  useLayoutEffect(() => { onHeightChangeRef.current = onHeightChange; });
  const setRef = useCallback((element: HTMLDivElement | null) => {
    setScroller(element);
    scrollerRef(element);
  }, [scrollerRef]);
  const getItemKey = useCallback((index: number) => itemKey(index, data[index]), [data, itemKey]);
  const virtualizer = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    count: data.length,
    getScrollElement: () => scroller,
    getItemKey,
    observeElementOffset: observeLiveOffset,
    estimateSize: () => 320,
    overscan: 2,
    paddingStart: 16,
    initialOffset: initialState?.scrollTop ?? Math.max(0, data.length * 320 - 500),
    initialMeasurementsCache: initialState?.measurements,
    // Let React batch resize notifications instead of recursively flushing
    // whole assistant turns while their markdown/activities are settling.
    useFlushSync: false,
    // Row tops and the content height are written straight to the DOM inside
    // the measurement callback. A row mounting above the viewport (scrolling
    // up) corrects scrollTop synchronously; if positions waited for the
    // batched re-render, a frame painted with the new scrollTop but old tops
    // and the whole column flashed by the estimate error.
    directDomUpdates: true,
    directDomUpdatesMode: "position",
    onChange: (instance) => {
      const total = instance.getTotalSize();
      if (total === lastTotal.current) return;
      lastTotal.current = total;
      onHeightChange();
      bottomUpdate.current?.();
    },
    scrollToFn: (offset, options, instance) => {
      // scrollToIndex can reconcile after a measurement. An upward gesture
      // invalidates that seek too, not just the next automatic follow frame.
      if (seekAllowed.current || options.adjustments !== undefined) {
        // A correction arrives before the grown height reaches the DOM. Near the
        // bottom the browser would clamp it, and the virtualizer's retry looks
        // like a seek, which an upward gesture blocks. Make room first.
        const content = contentRef.current;
        if (options.adjustments !== undefined && content) {
          content.style.height = `${instance.getTotalSize()}px`;
        }
        const before = instance.scrollElement?.scrollTop ?? 0;
        elementScroll(offset, options, instance);
        lastTop.current += (instance.scrollElement?.scrollTop ?? 0) - before;
      }
    },
  });
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = (item, _delta, instance) => {
    const list = instance.scrollElement;
    const row = instance.elementsCache.get(item.key);
    // Runs for every resize, so each element's height is known before it loads.
    const late = list && row
      ? lateGrowthAbove(row, list.getBoundingClientRect().top + READING_LINE_PX, movingUp.current, mediaHeights.current)
      : null;
    if (item.end <= (list?.scrollTop ?? 0)) return true;
    // A wheel can outrun rendering and land in or beyond rows that still have
    // their estimated height. A reader moving up came from the measured rows
    // below, so hold those; otherwise the estimate error (often a whole reply)
    // is added to the scroll. Seeks land on their own target.
    const measured = instance.itemSizeCache;
    if (measured.has(item.key)) {
      // Growth of a measured row never moves scrollTop, except for an image or
      // diagram that finished loading above the reading line.
      if (!list || !late || late.above === 0) return false;
      if (late.whole) return true;
      // Media below the line changed too. Correct only the part above, once the
      // new row positions are in the DOM and still before the next paint.
      queueMicrotask(() => {
        const before = list.scrollTop;
        list.scrollTop = before + late.above;
        lastTop.current += list.scrollTop - before;
        instance.scrollOffset = list.scrollTop;
      });
      return false;
    }
    if (seekAllowed.current || !movingUp.current) return false;
    for (let index = item.index + 1; index < instance.options.count; index++) {
      if (measured.has(instance.options.getItemKey(index))) return true;
    }
    return false;
  };

  useImperativeHandle(ref, () => ({
    scrollToIndex: ({ index, align = "start" }) => {
      seekAllowed.current = true;
      // Smooth seeks and dynamic row measurement have competing targets.
      virtualizer.scrollToIndex(index === "LAST" ? data.length - 1 : index, { align, behavior: "auto" });
    },
    cancelScroll: () => { seekAllowed.current = false; },
    getState: (receive) => receive({
      scrollTop: scroller?.scrollTop ?? 0,
      measurements: virtualizer.takeSnapshot(),
    }),
  }), [data.length, scroller, virtualizer]);

  const opened = useRef(false);
  useLayoutEffect(() => {
    if (!scroller || opened.current || data.length === 0) return;
    opened.current = true;
    if (!initialState) virtualizer.scrollToIndex(data.length - 1, { align: "end" });
  }, [data.length, initialState, scroller, virtualizer]);

  const { containerRef } = virtualizer;
  const setContentRef = useCallback((element: HTMLDivElement | null) => {
    contentRef.current = element;
    containerRef(element);
  }, [containerRef]);
  const rows = virtualizer.getVirtualItems();
  const startIndex = virtualizer.range?.startIndex ?? 0;
  useEffect(() => { onRangeChange(startIndex); }, [onRangeChange, startIndex]);
  useEffect(() => {
    if (!scroller) return;
    const update = () => onBottomChange(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 32);
    bottomUpdate.current = update;
    update();
    lastTop.current = scroller.scrollTop;
    const onScroll = () => {
      const top = scroller.scrollTop;
      if (top !== lastTop.current) movingUp.current = top < lastTop.current;
      lastTop.current = top;
      update();
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    const spacer = endSpacerRef.current;
    let spacerHeight = -1;
    const observer = new ResizeObserver((entries) => {
      update();
      // The end inset follows the overlaid composer dock. When it grows (a
      // multi-line draft, a new status bar) the content height changes too,
      // so let the tail controller re-pin while following; a reader who
      // scrolled up keeps their scrollTop untouched.
      for (const entry of entries) {
        if (entry.target !== spacer) continue;
        const height = entry.contentRect.height;
        if (spacerHeight >= 0 && height !== spacerHeight) onHeightChangeRef.current();
        spacerHeight = height;
      }
    });
    observer.observe(scroller);
    if (spacer) observer.observe(spacer);
    return () => {
      bottomUpdate.current = null;
      observer.disconnect();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [onBottomChange, scroller]);

  return (
    <div ref={setRef} data-testid="message-list" tabIndex={0} className={className}
      // `contain` still allows trackpad rubber-banding at the scroll boundary.
      // scrollPaddingBottom keeps focus / scrollIntoView targets clear of the
      // composer dock that floats over the list's bottom edge.
      style={{ overflowY: "auto", overscrollBehaviorY: "none", overflowAnchor: "none", position: "relative", outline: "none", scrollPaddingBottom: "var(--chat-dock-h, 0px)" }}>
      {/* Height and row tops are owned by directDomUpdates; React must not set them. */}
      <div ref={setContentRef} data-chat-list-content style={{ position: "relative", width: "100%" }}>
        {rows.map(row => (
          <div key={row.key} ref={virtualizer.measureElement} data-index={row.index}
            style={{ position: "absolute", left: 0, width: "100%" }}>
            {itemContent(row.index, data[row.index])}
          </div>
        ))}
      </div>
      {/* End inset matching the overlaid composer dock, so the last row can
          scroll fully above the glass. A real DOM box (not virtualizer
          paddingEnd) so scrollHeight — which both the tail controller and the
          LAST/end seek read — includes it. Defaults to 0 outside ChatPane. */}
      <div ref={endSpacerRef} aria-hidden data-chat-list-end-spacer
        style={{ height: "var(--chat-dock-h, 0px)", flexShrink: 0 }} />
    </div>
  );
}
