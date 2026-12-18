"use client";

import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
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
 *  row rhythm line up across sections. Tactile card skin: 1px border plus a
 *  hard 2px bottom edge (`tactile-card`, globals.css). */
export function SettingsGroup({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "tactile-card min-w-0 divide-y divide-border/60 overflow-hidden rounded-lg border-border bg-card",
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

/** Small muted label above a SettingsGroup ("Notify about", "Behavior"). */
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
        "px-0.5 pb-1.5 text-2xs font-medium text-muted-foreground",
        className,
      )}
    >
      {children}
    </h3>
  );
}

/** Linear-density row: 13px label, 12px muted description, ~52px tall. */
export const SETTINGS_ROW_CLASS =
  "flex min-h-13 items-center justify-between gap-6 px-4 py-2.5";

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
          <p className="mt-0.5 max-w-xl text-pretty text-xs leading-normal text-muted-foreground">
            {description}
          </p>
        ) : null}
        {children}
      </div>
      {control ? <div className="shrink-0">{control}</div> : null}
    </div>
  );
}

/** Section title block: plain sans semibold (Linear), never the serif
 *  display face (that one is reserved for the brand wordmark + chat hero). */
export function SectionHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div>
      <h2 className="text-xl font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      <p className="mt-1 max-w-xl text-pretty text-sm text-muted-foreground">
        {description}
      </p>
    </div>
  );
}

/** Sub-section title inside a section (13px semibold + muted line), for
 *  blocks that aren't a plain row group: Wallpaper, Skin, Presets… */
export function SettingsSubheading({
  title,
  description,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      {description ? (
        <p className="mt-0.5 max-w-xl text-pretty text-xs leading-normal text-muted-foreground">
          {description}
        </p>
      ) : null}
    </div>
  );
}

/** Inline warning strip ("Notifications are blocked", "Needs Accessibility")
 *  with its actions on the right. */
export function SettingsCallout({
  children,
  actions,
  className,
}: {
  children: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning/8 py-2 pr-2 pl-3 text-xs text-warning shadow-[0_2px_0_color-mix(in_oklab,var(--warning)_22%,transparent)]",
        className,
      )}
    >
      <span className="min-w-0">{children}</span>
      {actions ? <div className="flex shrink-0 gap-2">{actions}</div> : null}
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
        <SegmentedControl
          value={value}
          onValueChange={onChange}
          aria-label={label}
          size="sm"
        >
          {options.map((o) => (
            <SegmentedControlItem key={o.value} value={o.value}>
              {o.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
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
