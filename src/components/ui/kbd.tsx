import * as React from "react";
import { cn } from "@/lib/utils";

/**
 * Small key cap for keyboard shortcut hints. Uses the system UI font instead of
 * our brand mono, because modifier glyphs (⌘ ⇧ ⌃ ⌥ ↵) only render correctly
 * in platform fonts — most custom mono families render them as boxes or with
 * inconsistent baselines.
 *
 * min-w keeps single glyphs (⌘, K) square instead of narrower than tall; the
 * inset bottom edge (--lip-color-soft, the tactile token set in globals.css)
 * reads as a physical cap. `border` stays in the base (as
 * transparent) so callers' border-color overrides keep working.
 */
export function Kbd({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"kbd"> & { variant?: "default" | "outline" }) {
  return (
    <kbd
      data-slot="kbd"
      data-variant={variant}
      className={cn(
        "pointer-events-none inline-flex h-4.5 min-w-4.5 items-center justify-center gap-0.5 rounded-[5px] border border-transparent px-1 text-2xs leading-none font-medium tabular-nums text-muted-foreground select-none",
        variant === "default" &&
          // Fill via a var so a caller's bg-* replaces it in both themes (a
          // dark:bg-* here would survive tailwind-merge and win in dark).
          "bg-(--kbd-fill) shadow-[inset_0_-1px_0_var(--lip-color-soft)] [--kbd-fill:color-mix(in_oklab,var(--foreground)_6%,transparent)] dark:[--kbd-fill:color-mix(in_oklab,var(--foreground)_9%,transparent)]",
        variant === "outline" && "border-b-2 border-foreground/15 bg-transparent px-1.5",
        "font-[system-ui,-apple-system,'SF_Pro_Text','Segoe_UI',sans-serif]",
        className
      )}
      {...props}
    />
  );
}

/** Lays out a key combination (⌘ + K) as separate caps. */
export function KbdGroup({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-0.5", className)}
      {...props}
    />
  );
}
