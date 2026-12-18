import { cn } from "@/lib/utils"

// A muted-ink block that breathes in a few stepped frames (animate-skeleton in
// globals.css) instead of animate-pulse's per-vsync repaint, and holds still
// under reduced motion.
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn(
        "rounded-md bg-(--skeleton-fill) motion-safe:animate-skeleton [--skeleton-fill:color-mix(in_oklab,var(--muted-foreground)_12%,transparent)] dark:[--skeleton-fill:color-mix(in_oklab,var(--muted-foreground)_16%,transparent)]",
        className
      )}
      {...props}
    />
  )
}

export { Skeleton }
