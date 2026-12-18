import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * Tactile card: 1px border + a hard 2px bottom edge (the `tactile-card*`
 * utilities in globals.css). Linear density: 13px text, 16px side padding
 * (12px for size="sm").
 *
 * variant="interactive" adds hover (darker edge + faint fill), press (sinks
 * onto its edge) and a brand "selected" state driven by aria-pressed /
 * aria-checked / aria-selected / data-selected="true" / data-state="on|active|checked".
 * Render it as the real control with `asChild` (<button>, <a>, a Radix item).
 */
const cardVariants = cva(
  "group/card flex flex-col rounded-lg border-border bg-card text-sm text-card-foreground",
  {
    variants: {
      variant: {
        default: "tactile-card",
        interactive:
          "tactile-card-interactive cursor-default text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
      },
      size: {
        default: "gap-3 py-3.5",
        sm: "gap-2 py-2.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Card({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof cardVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "div"
  return (
    <Comp
      data-slot="card"
      data-variant={variant}
      data-size={size}
      className={cn(cardVariants({ variant, size }), className)}
      {...props}
    />
  )
}

const CARD_PX = "px-4 group-data-[size=sm]/card:px-3"

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "grid auto-rows-min items-start gap-0.5 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-3",
        CARD_PX,
        className
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-title"
      className={cn("text-sm leading-snug font-semibold text-foreground", className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-description"
      className={cn("text-md text-muted-foreground", className)}
      {...props}
    />
  )
}

/** Top-right slot in CardHeader (a button, badge or menu). */
function CardAction({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        "col-start-2 row-span-2 row-start-1 flex items-center gap-1 self-start justify-self-end",
        className
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn(CARD_PX, className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center gap-2 [.border-t]:pt-3", CARD_PX, className)}
      {...props}
    />
  )
}

export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  cardVariants,
}
