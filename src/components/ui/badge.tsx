import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

/**
 * Small status / count pill. Same skin as <Kbd>: a soft tinted fill with a
 * 1px darker bottom lip, tinted from the text color so every tone gets a
 * matching lip. Static (no press); wrap in a Button for actions.
 */
const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 rounded-[5px] border border-transparent leading-none font-medium whitespace-nowrap tabular-nums shadow-[inset_0_-1px_0_color-mix(in_oklab,currentColor_22%,transparent)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3",
  {
    variants: {
      variant: {
        default: "bg-muted text-muted-foreground",
        outline: "border-border bg-transparent text-muted-foreground",
        brand: "bg-primary/12 text-primary dark:bg-primary/20",
        solid:
          "bg-primary text-primary-foreground shadow-[inset_0_-1px_0_var(--lip-color-strong)]",
        success: "bg-success/12 text-success dark:bg-success/18",
        warning: "bg-warning/12 text-warning dark:bg-warning/20",
        destructive: "bg-destructive/10 text-destructive dark:bg-destructive/18",
        info: "bg-info/12 text-info dark:bg-info/18",
      },
      size: {
        sm: "h-4 px-1 text-[10px] tracking-wide uppercase",
        default: "h-5 px-1.5 text-2xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"
  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
