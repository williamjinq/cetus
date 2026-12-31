"use client";
import type { SVGProps } from "react";
import { indicatorLoop, indicatorSteps } from "@/lib/indicator-motion";
import { cn } from "@/lib/utils";

const PERIOD_MS = 900;

// The whole mark turns; the track is a full circle, so only the arc is seen
// to move. See indicator-motion.ts for why it is a stepped transform.
const turning = indicatorLoop(
  [
    { transform: "rotate(0deg)", easing: `steps(${indicatorSteps(PERIOD_MS)})` },
    { transform: "rotate(360deg)" },
  ],
  PERIOD_MS,
);

/** The shared loading spinner: a quarter-ish arc riding a faint track. */
export function Spinner({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      className={cn("size-4 shrink-0", className)}
      {...props}
      ref={turning}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" opacity="0.25" />
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="14 43"
      />
    </svg>
  );
}
