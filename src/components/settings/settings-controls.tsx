"use client";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** A few placeholder rows for a list section's cold load — shown while the
 *  section's data is still null, so the body doesn't flash empty then snap in
 *  (the heading already shows its own "Loading…" label). Each placeholder
 *  mirrors a real row (label + description on the left, control on the
 *  right) so the content swaps in without a layout jump. */
export function SettingsRowsSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <SettingsGroup className="mt-3" aria-busy="true" role="status">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className={SETTINGS_ROW_CLASS}>
          <div className="min-w-0 space-y-1.5">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-2.5 w-56 max-w-full" />
          </div>
          <Skeleton className="h-5 w-9 shrink-0 rounded-full" />
        </div>
      ))}
    </SettingsGroup>
  );
}

/** A card of related rows. Rows touch; only the hairline divider separates
 *  them. Every settings section groups its rows this way so left edges and
 *  row rhythm line up across sections. */
export function SettingsGroup({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "min-w-0 divide-y divide-border/50 overflow-hidden rounded-xl border border-border/60 bg-card/40 dark:bg-foreground/[0.02]",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

/** Back-compat alias: list-style sections (runtimes, slash commands) use the
 *  same card as toggle groups. */
export const SettingsList = SettingsGroup;

/** Small muted heading above a SettingsGroup ("Notify about", "Behavior"). */
export function SettingsGroupLabel({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <h3
      className={cn(
        "px-1 pb-2 text-xs font-medium text-muted-foreground",
        className,
      )}
    >
      {children}
    </h3>
  );
}

const SETTINGS_ROW_CLASS =
  "flex min-h-14 items-center justify-between gap-6 px-4 py-3";

/** Label + description on the left, one control on the right. */
export function SettingsRow({
  label,
  description,
  control,
  htmlFor,
  className,
  labelAddon,
  children,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  control?: React.ReactNode;
  htmlFor?: string;
  className?: string;
  /** Inline extra next to the label (e.g. a version string). */
  labelAddon?: React.ReactNode;
  /** Content rendered under the row's text (e.g. a progress bar). */
  children?: React.ReactNode;
}) {
  return (
    <div className={cn(SETTINGS_ROW_CLASS, className)}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Label htmlFor={htmlFor} className="text-sm font-medium">
            {label}
          </Label>
          {labelAddon}
        </div>
        {description ? (
          <p className="mt-0.5 max-w-2xl text-pretty text-xs leading-normal text-muted-foreground">
            {description}
          </p>
        ) : null}
        {children}
      </div>
      {control ? <div className="shrink-0">{control}</div> : null}
    </div>
  );
}

export function SectionHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div>
      <h2 className="font-serif-display text-[1.625rem] leading-[1.15] text-foreground">
        {title}
      </h2>
      <p className="mt-1.5 max-w-2xl text-pretty text-sm text-muted-foreground">
        {description}
      </p>
    </div>
  );
}

export function SegmentRow<T extends string>({
  label,
  description,
  value,
  onChange,
  options,
}: {
  label: string;
  description: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <SettingsRow
      label={label}
      description={description}
      control={
        <div className="flex items-center rounded-md border border-border bg-muted p-0.5 text-xs">
          {options.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => onChange(o.value)}
              className={cn(
                "rounded px-2.5 py-1 font-medium transition-colors",
                value === o.value
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {o.label}
            </button>
          ))}
        </div>
      }
    />
  );
}

export function ToggleRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <SettingsRow
      htmlFor={id}
      label={label}
      description={description}
      control={
        <Switch
          id={id}
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled}
        />
      }
    />
  );
}
