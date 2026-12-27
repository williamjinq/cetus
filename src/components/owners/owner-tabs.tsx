"use client";
// The owner's tab bar: flat labels, and one raised cap that slides to the
// selected tab.
import { useLayoutEffect, useRef, useState } from "react";
import {
  Activity,
  BookOpen,
  CalendarClock,
  Inbox,
  LayoutDashboard,
  SlidersHorizontal,
  type LucideIcon,
} from "lucide-react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { Badge } from "@/components/ui/badge";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { RsiIcon } from "./rsi-icon";

const TABS = [
  ["overview", LayoutDashboard],
  ["method", RsiIcon],
  ["activity", Activity],
  ["inbox", Inbox],
  ["schedule", CalendarClock],
  ["memory", BookOpen],
  ["settings", SlidersHorizontal],
] as const satisfies readonly (readonly [string, LucideIcon])[];

export type OwnerTab = (typeof TABS)[number][0];

export function OwnerTabList({ tab, waiting }: { tab: OwnerTab; waiting: number }) {
  const { t } = useTranslation("owners");
  const listRef = useRef<HTMLDivElement>(null);
  const [cap, setCap] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const active = () => list.querySelector<HTMLElement>("[data-state=active]");
    const measure = () => {
      const el = active();
      if (el) setCap({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    active()?.scrollIntoView({ block: "nearest", inline: "nearest" });
    // Labels change width with the language, the font and the inbox count.
    const watch = new ResizeObserver(measure);
    for (const child of list.children) watch.observe(child);
    return () => watch.disconnect();
  }, [tab]);

  return (
    <TabsPrimitive.List
      ref={listRef}
      className="scrollbar-none relative -mx-1 flex items-center gap-0.5 overflow-x-auto px-1 pb-1"
    >
      {cap && (
        <span
          aria-hidden
          className="tactile-card absolute left-0 top-0 h-8 rounded-lg border-border bg-card transition-[translate,width] duration-(--motion-slow) ease-out motion-reduce:transition-none dark:bg-accent"
          style={{ width: cap.width, translate: `${cap.left}px 0` }}
        />
      )}
      {TABS.map(([value, Icon]) => (
        <TabsPrimitive.Trigger
          key={value}
          value={value}
          className={cn(
            "group relative flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium text-muted-foreground outline-none transition-colors duration-(--motion-fast) motion-reduce:transition-none",
            "hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[state=active]:text-foreground",
          )}
        >
          <Icon className="size-3.5 transition-colors duration-(--motion-fast) group-data-[state=active]:text-primary motion-reduce:transition-none" />
          {t(`tab.${value}`)}
          {value === "inbox" && waiting > 0 && (
            <Badge variant="warning" className="h-4 min-w-4 px-1">
              {waiting}
            </Badge>
          )}
        </TabsPrimitive.Trigger>
      ))}
    </TabsPrimitive.List>
  );
}
