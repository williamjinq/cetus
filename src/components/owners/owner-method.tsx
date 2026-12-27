"use client";
// RSI made visible. The first loop moves the goal's number; the second changes
// the owner's own rules. The pulse sums both up on the Overview, and the Method
// tab plays the second loop back, change by change.
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Pause, RotateCcw } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useTranslation } from "@/lib/i18n";
import { hitRate, readingBy, sameRule, type MethodStep, type StepKind } from "@/lib/owner-method";
import type { Owner } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MetricTable } from "./metric-chart";
import { fmt, signed } from "./metric-format";
import { EmptyNote, SectionLabel } from "./owner-status";
import { TrendLine, useGlide, valueAt } from "./trend-line";
import { useOwnerRsi, type OwnerRsi } from "./use-owner-rsi";

const BADGE: Record<StepKind, "success" | "destructive" | "warning" | "default"> = {
  start: "default",
  kept: "success",
  reverted: "destructive",
  extended: "default",
  trial: "warning",
};

/** "2026-12-21" as "Dec 21", in local time. */
function formatDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Changes a replay walks through before it gets long. */
const MAX_STEPS = 12;

/** The newest changes; older ones fold into the starting point. */
function visibleSteps(all: MethodStep[]): MethodStep[] {
  const extra = all.length - MAX_STEPS;
  return extra > 0
    ? [{ ...all[extra], kind: "start" }, ...all.slice(extra + 1)]
    : all;
}

/** Leads the Overview: the goal's number and its line, then the record of the
 *  owner's own judgment, which opens the Method tab. */
export function OwnerPulse({
  rsi,
  onShowMethod,
}: {
  /** Null while loading. */
  rsi: OwnerRsi | null;
  onShowMethod: () => void;
}) {
  const { t } = useTranslation("owners");
  // Same height while loading, so the page below doesn't jump.
  if (!rsi) return <div className="h-[213px]" aria-hidden />;
  const { series } = rsi;
  const last = series.at(-1);
  const rate = hitRate(rsi.bets);
  const kept = rsi.method.history.filter((h) => h.outcome === "kept").length;
  const reverted = rsi.method.history.filter((h) => h.outcome === "reverted").length;
  return (
    <Card className="gap-0 overflow-hidden py-0">
      <div className="flex h-40 gap-8 px-5 pb-3 pt-4">
        <div className="flex w-44 min-w-0 shrink-0 flex-col">
          <span className="line-clamp-2 text-xs text-muted-foreground" title={last?.name}>
            {last?.name ?? t("overview.metrics")}
          </span>
          <span className="mt-1 text-4xl font-semibold tracking-tight tabular-nums text-foreground">
            {last ? fmt(last.value) : "—"}
          </span>
          <span className="mt-1 text-xs tabular-nums text-muted-foreground">
            {!last
              ? t("pulse.noMetric")
              : series.length > 1 &&
                `${signed(last.value - series[0].value)} ${t("metrics.sinceFirst")}`}
          </span>
        </div>
        {last && series.length > 1 && (
          <div className="min-w-0 flex-1 pt-1">
            <TrendLine points={series} hover className="h-28" />
            <MetricTable name={last.name} points={series} />
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={onShowMethod}
        aria-label={t("pulse.open")}
        className="group flex h-[51px] w-full items-center gap-8 border-t border-border px-5 text-left outline-none transition-colors duration-(--motion-fast) hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none"
      >
        <Figure
          label={t("pulse.predictions")}
          value={rate.of > 0 ? `${Math.round((rate.right / rate.of) * 100)}%` : "—"}
          note={rate.of > 0 ? t("pulse.ofSettled", rate) : t("pulse.noneSettled")}
          className="min-w-44"
        />
        <Figure
          label={t("pulse.rules")}
          value={String(rsi.method.rules.length)}
          note={kept + reverted > 0 ? t("pulse.changes", { kept, reverted }) : t("pulse.noChanges")}
        />
        <ChevronRight
          aria-hidden
          className="ml-auto size-4 shrink-0 text-muted-foreground opacity-60 group-hover:opacity-100"
        />
      </button>
    </Card>
  );
}

function Figure({
  label,
  value,
  note,
  className,
}: {
  label: string;
  value: string;
  note: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex min-w-0 items-baseline gap-1.5 truncate text-xs tabular-nums text-muted-foreground",
        className,
      )}
    >
      {label}
      <span className="text-sm font-semibold text-foreground">{value}</span>
      <span className="truncate text-2xs">{note}</span>
    </span>
  );
}

export function OwnerMethodTab({ owner, version }: { owner: Owner; version: string }) {
  const { t } = useTranslation("owners");
  const rsi = useOwnerRsi(owner.id, version);
  if (!rsi) return null;
  if (rsi.error) return <EmptyNote>{t("method.error", { error: rsi.error })}</EmptyNote>;
  if (rsi.method.rules.length === 0 && rsi.steps.length === 1) {
    return <EmptyNote>{t("method.empty")}</EmptyNote>;
  }
  // Remount when a change lands, so the replay starts from the new end.
  return <Replay key={rsi.steps.length} rsi={rsi} />;
}

const STEP_MS = 1500;

function Replay({ rsi }: { rsi: OwnerRsi }) {
  const { t } = useTranslation("owners");
  const steps = visibleSteps(rsi.steps);
  const last = steps.length - 1;
  const [index, setIndex] = useState(last);
  const [playing, setPlaying] = useState(false);
  const step = steps[index];

  useEffect(() => {
    if (!playing) return;
    if (index >= last) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => setIndex(index + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, index, last]);

  // The newest step shows today's numbers; earlier ones, the numbers of their day.
  const by = index === last ? undefined : step.date;
  const { series } = rsi;
  // How far along the line that is; the dot and the number travel together.
  const reached =
    by === undefined
      ? series.length - 1
      : by === ""
        ? 0
        : Math.max(0, series.filter((p) => readingBy([p], by) !== null).length - 1);
  const at = useGlide(Math.max(0, reached));
  const whole = series.every((p) => Number.isInteger(p.value));
  const value = series.length > 0 ? valueAt(series, at) : null;
  const metric = value !== null && whole ? Math.round(value) : value;
  const rate = by === "" ? { right: 0, of: 0 } : hitRate(rsi.bets, by);

  return (
    <div className="grid grid-cols-1 gap-6">
      <Card className="relative grid grid-cols-1 gap-0 overflow-hidden py-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="flex min-w-0 flex-col p-5 md:pr-6">
          <span className="truncate text-xs text-muted-foreground">
            {rsi.series[0]?.name ?? t("pulse.noMetric")}
          </span>
          <span className="mt-1 text-4xl font-semibold tracking-tight tabular-nums text-foreground">
            {metric === null ? "—" : fmt(metric)}
          </span>
          <span className="mt-1.5 text-xs tabular-nums text-muted-foreground">
            {t("pulse.predictions")}:{" "}
            {rate.of > 0 ? t("pulse.ofSettled", rate) : t("pulse.noneSettled")}
          </span>
          {series.length > 1 && (
            <div className="mt-6 flex min-h-48 flex-1 flex-col *:flex-1">
              <TrendLine points={series} at={at} className="flex-1" />
            </div>
          )}
        </div>
        <div className="flex min-w-0 flex-col border-t border-border p-3 md:border-l md:border-t-0">
          <ol
            aria-label={t("method.changes")}
            className={cn(
              "scrollbar-slim min-h-0 flex-1 overflow-y-auto",
              // One height for every step, so the page holds still in a replay.
              last > 4 && "h-[420px] flex-none",
            )}
          >
            {steps.map((s, i) => (
              <StepRow
                key={i}
                step={s}
                trial={s.kind === "trial" ? rsi.method.trial : null}
                active={i === index}
                future={i > index}
                onSelect={() => {
                  setPlaying(false);
                  setIndex(i);
                }}
              />
            ))}
          </ol>
          {last === 0 ? (
            <p className="px-3 py-3 text-xs leading-relaxed text-muted-foreground">
              {t("method.none")}
            </p>
          ) : (
            <div className="flex items-center gap-3 px-3 pb-1 pt-3">
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => {
                  if (playing) return setPlaying(false);
                  setIndex(0);
                  setPlaying(true);
                }}
              >
                {playing ? <Pause className="size-3.5" /> : <RotateCcw className="size-3.5" />}
                {playing ? t("method.pause") : t("method.replay")}
              </Button>
            </div>
          )}
        </div>
      </Card>

      <section>
        <SectionLabel>
          {index === last
            ? t("method.rulesNow")
            : step.date
              ? t("method.rulesThen", { date: formatDay(step.date) })
              : t("method.rulesStart")}
        </SectionLabel>
        <Card className="gap-0 py-0">
        <ol className="divide-y divide-border">
          {step.rules.map((rule, i) => {
            const fresh = step.kind === "kept" && sameRule(rule, step.rule);
            return (
              <li
                key={rule}
                className={cn(
                  "flex gap-3 px-5 py-2.5 text-sm leading-relaxed text-foreground transition-colors duration-500 motion-reduce:transition-none",
                  fresh && "bg-primary/8",
                )}
              >
                <span
                  className={cn(
                    "w-4 shrink-0 tabular-nums",
                    fresh ? "text-primary" : "text-muted-foreground",
                  )}
                >
                  {i + 1}
                </span>
                <span className="min-w-0">{rule}</span>
              </li>
            );
          })}
        </ol>
        </Card>
      </section>
    </div>
  );
}

function StepRow({
  step,
  trial,
  active,
  future,
  onSelect,
}: {
  step: MethodStep;
  trial: OwnerRsi["method"]["trial"];
  active: boolean;
  /** Not reached yet in the replay. */
  future: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation("owners");
  const ref = useRef<HTMLLIElement>(null);
  // Scroll the list only, never the page behind it.
  useEffect(() => {
    const row = ref.current;
    const list = row?.parentElement;
    if (!active || !row || !list) return;
    const r = row.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    if (r.top < l.top) list.scrollTop += r.top - l.top;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom;
  }, [active]);
  return (
    <li ref={ref}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "step" : undefined}
        className={cn(
          "grid w-full grid-cols-[3rem_minmax(0,1fr)_auto] items-baseline gap-x-2 rounded-md px-3 py-2 text-left text-sm transition-[background-color,opacity] duration-(--motion-fast) motion-reduce:transition-none",
          active ? "bg-accent" : "hover:bg-accent/60",
          future && "opacity-40",
        )}
      >
        <span className="text-2xs tabular-nums text-muted-foreground">
          {step.date ? formatDay(step.date) : t("method.start")}
        </span>
        <span
          className={cn(
            "min-w-0 leading-snug text-foreground",
            !active && "truncate",
            step.kind === "reverted" &&
              "text-muted-foreground line-through decoration-muted-foreground/60",
          )}
        >
          {step.rule || t("method.startRule", { count: step.rules.length })}
        </span>
        {step.kind === "start" ? (
          <span />
        ) : (
          <Badge variant={BADGE[step.kind]}>{t(`method.${step.kind}`)}</Badge>
        )}
        {active && (step.note || trial) && (
          <span className="col-start-2 col-end-4 mt-1 block text-xs leading-relaxed text-muted-foreground">
            {step.note}
            {trial?.measure && (
              <span className="mt-1 block">
                {t("method.judgedBy", { measure: trial.measure })}
              </span>
            )}
            {trial?.checkOn && (
              <span className="mt-1 block">
                {t("method.checkOn", { date: formatDay(trial.checkOn) })}
              </span>
            )}
          </span>
        )}
      </button>
    </li>
  );
}
