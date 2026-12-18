"use client"

import * as React from "react"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * Segmented control: a pressed-in well holding flat options; the selected one
 * is a raised tactile key cap (2px lip, sinks 1px on press). Single-select and
 * never empty (clicking the active item keeps it). Arrow keys move focus.
 *
 *   <SegmentedControl value={view} onValueChange={setView} aria-label="View">
 *     <SegmentedControlItem value="list">List</SegmentedControlItem>
 *     <SegmentedControlItem value="board">Board</SegmentedControlItem>
 *   </SegmentedControl>
 */
function SegmentedControl<T extends string = string>({
  className,
  value,
  onValueChange,
  size = "default",
  fill = false,
  children,
  ...props
}: Omit<
  React.ComponentProps<typeof ToggleGroupPrimitive.Root>,
  "type" | "value" | "defaultValue" | "onValueChange"
> & {
  value: T
  onValueChange: (value: T) => void
  size?: "sm" | "default"
  /** Stretch to the container width with equal-width items. */
  fill?: boolean
}) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="segmented-control"
      data-size={size}
      data-fill={fill || undefined}
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T)
      }}
      className={cn(
        "group/segmented inline-flex w-fit items-center gap-0.5 rounded-lg border border-border bg-well p-0.5 shadow-[inset_0_1px_2px_var(--well-shade)]",
        fill && "flex w-full",
        className
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Root>
  )
}

function SegmentedControlItem({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return (
    <ToggleGroupPrimitive.Item
      data-slot="segmented-control-item"
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-md border border-transparent px-2.5 font-medium whitespace-nowrap text-muted-foreground outline-none select-none transition-[background-color,color,border-color] duration-(--motion-fast) ease-out motion-reduce:transition-none hover:text-foreground disabled:pointer-events-none disabled:opacity-50",
        "group-data-[size=default]/segmented:h-7 group-data-[size=default]/segmented:text-sm group-data-[size=sm]/segmented:h-6 group-data-[size=sm]/segmented:px-2 group-data-[size=sm]/segmented:text-xs group-data-[fill]/segmented:flex-1",
        // Selected: a raised cap on the well (smaller lip at this size).
        "data-[state=on]:tactile data-[state=on]:border-border data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:[--lip-sink:1px] data-[state=on]:[--lip:2px] dark:data-[state=on]:bg-accent",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        className
      )}
      {...props}
    />
  )
}

export { SegmentedControl, SegmentedControlItem }
