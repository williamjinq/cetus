"use client";
import type { HTMLAttributes } from "react";
import { indicatorLoop, indicatorSteps } from "@/lib/indicator-motion";
import { cn } from "@/lib/utils";

const PERIOD_MS = 1000;
const STEPS = `steps(${indicatorSteps(PERIOD_MS)})`;

// The band slides one mask period to the right while the label slides the
// same distance back, so the text stays put and only the dim band travels.
// The distances match the widths set by `.shimmer-text` in globals.css.
const bandSliding = indicatorLoop(
  [{ transform: "translateX(0)", easing: STEPS }, { transform: "translateX(66.6667%)" }],
  PERIOD_MS,
);
const labelHolding = indicatorLoop(
  [{ transform: "translateX(0)", easing: STEPS }, { transform: "translateX(-200%)" }],
  PERIOD_MS,
);

/**
 * One line of muted status text with a fainter band sweeping through it while
 * `active`. Always a single line; it truncates with an ellipsis when its
 * parent constrains it. Inactive, it is a plain span with `className`.
 */
export function ShimmerText({
  active = true,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { active?: boolean }) {
  if (!active) {
    return (
      <span className={className} {...props}>
        {children}
      </span>
    );
  }
  return (
    <span className={cn("shimmer-text", className, "text-muted-foreground")} {...props}>
      <span ref={bandSliding}>
        <span ref={labelHolding}>{children}</span>
      </span>
    </span>
  );
}
