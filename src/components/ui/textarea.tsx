import * as React from "react"

import { cn } from "@/lib/utils"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        // overflow-x-hidden: WebKit counts the textarea's own padding as scrollable
        // overflow, so even an empty field can be trackpad-swiped sideways. Content
        // always soft-wraps, so horizontal scrolling is never needed.
        "flex field-sizing-content min-h-16 w-full overflow-x-hidden rounded-md border border-input bg-well px-2.5 py-2 text-base shadow-[inset_0_1px_2px_var(--well-shade)] transition-[color,border-color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-(--field-focus-border) focus-visible:ring-2 focus-visible:ring-(--field-focus-halo) disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 md:text-sm dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
