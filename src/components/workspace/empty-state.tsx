import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The one empty-state pattern for secondary surfaces (workspace panel, file
 * preview, automations, board, screen history): a small framed icon over a
 * muted noun phrase, an optional sentence, and at most one row of actions.
 * Two faint tilted tiles behind the icon give it a little depth without
 * an illustration.
 */
export function EmptyState({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon: ReactNode;
  title?: ReactNode;
  description?: ReactNode;
  /** Actions: keep to one row of outline / ghost buttons. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex max-w-sm flex-col items-center gap-5 px-6 py-12 text-center",
        className,
      )}
    >
      <div className="relative" aria-hidden="true">
        <span className="absolute inset-0 -translate-x-2 -rotate-10 scale-[0.84] rounded-lg border border-border/60 bg-card opacity-60" />
        <span className="absolute inset-0 translate-x-2 rotate-10 scale-[0.84] rounded-lg border border-border/60 bg-card opacity-60" />
        <div className="relative grid size-10 place-items-center rounded-lg border border-border/70 bg-card text-muted-foreground shadow-[0_1px_0_rgb(0_0_0/0.04)] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] [&_svg]:size-[18px]">
          {icon}
        </div>
      </div>
      {title || description ? (
        <div className="flex flex-col gap-1.5">
          {title ? (
            <p className="text-sm font-medium text-foreground">{title}</p>
          ) : null}
          {description ? (
            <p className="text-balance text-sm text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
      ) : null}
      {children ? (
        <div className="flex flex-wrap justify-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}
