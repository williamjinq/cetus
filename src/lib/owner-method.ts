// Reads the second loop out of an owner's home: METHOD.md (its own rules, each
// one a trial), EXPERIMENTS.md (how often its predictions came true) and the
// metric GOAL.md names. The owner writes these files by hand, so every reader
// here skips what it can't make sense of instead of failing.
import type { OwnerMetricPoint } from "@/lib/types";

export type MethodOutcome = "kept" | "reverted" | "extended";
export type StepKind = "start" | MethodOutcome | "trial";

export interface MethodChange {
  date: string;
  outcome: MethodOutcome;
  rule: string;
  replaced: string;
  evidence: string;
}

export interface MethodTrial {
  rule: string;
  replaces: string;
  why: string;
  measure: string;
  started: string;
  checkOn: string;
}

export interface OwnerMethod {
  rules: string[];
  trial: MethodTrial | null;
  history: MethodChange[];
}

/** One moment in the life of an owner's method. */
export interface MethodStep {
  kind: StepKind;
  /** YYYY-MM-DD, or "" for the start. */
  date: string;
  rule: string;
  replaced: string;
  note: string;
  /** The rules in force right after this step. */
  rules: string[];
}

export interface SettledBet {
  won: boolean;
  /** YYYY-MM-DD */
  checkOn: string;
}

const DATE = /\d{4}-\d{2}-\d{2}/;

/** Drop what is only there as a template: HTML comments and code fences. */
function prose(source: string): string[] {
  const lines = source
    .replace(/\r\n?/g, "\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n");
  let fenced = false;
  return lines.filter((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced;
      return false;
    }
    return !fenced;
  });
}

function section(lines: string[], title: RegExp): string[] {
  const start = lines.findIndex((l) => {
    const m = /^##\s+(.*)/.exec(l);
    return m !== null && title.test(m[1]);
  });
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l));
  return lines.slice(start + 1, end < 0 ? undefined : end);
}

/** List items with their wrapped lines joined; nested items stay on their own
 *  line of the parent, as "\n- Key: value". */
function items(lines: string[]): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const top = /^(?:[-*]|\d+[.)])\s+(.*)/.exec(line);
    const nested = /^\s+[-*]\s+(.*)/.exec(line);
    if (top) out.push(top[1].trim());
    else if (!out.length || !line.trim()) continue;
    else if (nested) out[out.length - 1] += `\n- ${nested[1].trim()}`;
    else out[out.length - 1] += ` ${line.trim()}`;
  }
  return out.filter(Boolean);
}

/** The value of the first "Key: value" whose key matches. */
function field(list: string[], key: RegExp): string {
  for (const item of list) {
    const m = /^\**([^:*]+?)\**\s*:\**\s*(.*)$/s.exec(item);
    if (m && key.test(m[1])) return m[2].trim();
  }
  return "";
}

export function parseMethod(source: string): OwnerMethod {
  const lines = prose(source);
  const trialItems = items(section(lines, /^(on )?trial\b/i));
  const rule = field(trialItems, /^(new )?rule$/i);
  const dates = field(trialItems, /^started/i);
  const trial = rule
    ? {
        rule,
        replaces: field(trialItems, /^replace/i),
        why: field(trialItems, /^(why|reason)/i),
        measure: field(trialItems, /^measure/i),
        started: DATE.exec(dates)?.[0] ?? "",
        checkOn:
          DATE.exec(field(trialItems, /^check/i))?.[0] ??
          dates.match(new RegExp(DATE, "g"))?.[1] ??
          "",
      }
    : null;
  const history = items(section(lines, /^history\b/i)).flatMap((item): MethodChange[] => {
    const [head, ...rest] = item.split("\n- ");
    const m =
      /^\**(\d{4}-\d{2}-\d{2})\**[\s:—–-]*\**(kept|reverted|extended)\**[\s:—–-]*(.+)$/i.exec(head);
    if (!m) return [];
    return [
      {
        date: m[1],
        outcome: m[2].toLowerCase() as MethodOutcome,
        rule: m[3].trim(),
        replaced: field(rest, /^replace/i),
        evidence: field(rest, /^evidence/i),
      },
    ];
  });
  history.sort((a, b) => a.date.localeCompare(b.date));
  return { rules: items(section(lines, /^rules\b/i)), trial, history };
}

const normal = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const sameRule = (a: string, b: string) => normal(a) === normal(b);

/** "No written rule. I guessed." names a habit; it is not a rule to restore. */
function replacedRule(text: string): string {
  const s = text.trim();
  return !s || /^(none|nothing|n\/a|new rule|no [a-z ]*rule)\b/i.test(s) ? "" : s;
}

/** Oldest first. METHOD.md holds only today's rules, so earlier sets are found
 *  by undoing each kept change, newest to oldest. */
export function methodSteps({ rules, trial, history }: OwnerMethod): MethodStep[] {
  const steps: MethodStep[] = [];
  let now = [...rules];
  for (const h of [...history].reverse()) {
    steps.unshift({
      kind: h.outcome,
      date: h.date,
      rule: h.rule,
      replaced: h.replaced,
      note: h.evidence,
      rules: now,
    });
    if (h.outcome !== "kept") continue;
    const before = replacedRule(h.replaced);
    now = now.flatMap((r) => (sameRule(r, h.rule) ? (before ? [before] : []) : [r]));
  }
  steps.unshift({ kind: "start", date: "", rule: "", replaced: "", note: "", rules: now });
  if (trial) {
    steps.push({
      kind: "trial",
      date: trial.started,
      rule: trial.rule,
      replaced: trial.replaces,
      note: trial.why,
      rules,
    });
  }
  return steps;
}

/** Experiments with an answer. Inconclusive ones say nothing about the
 *  prediction, so they are left out. */
export function parseSettledBets(source: string): SettledBet[] {
  const bets: SettledBet[] = [];
  const lines = prose(source);
  lines.forEach((line, i) => {
    const status = /^##\s+.*\b(won|lost)\b[)\]*\s]*$/i.exec(line)?.[1];
    if (!status) return;
    const end = lines.findIndex((l, j) => j > i && /^#{1,2}\s/.test(l));
    const body = items(lines.slice(i + 1, end < 0 ? undefined : end));
    bets.push({
      won: status.toLowerCase() === "won",
      checkOn: DATE.exec(field(body, /^check/i))?.[0] ?? "",
    });
  });
  return bets;
}

/** Predictions that came true, out of those settled by a date (all without one). */
export function hitRate(bets: SettledBet[], by?: string): { right: number; of: number } {
  const due = by ? bets.filter((b) => b.checkOn && b.checkOn <= by) : bets;
  return { right: due.filter((b) => b.won).length, of: due.length };
}

/** The metric GOAL.md calls its north star; without one, the first recorded.
 *  The hit rate is about the owner, never about the goal. */
export function headlineSeries(
  points: OwnerMetricPoint[],
  goalFile: string,
): OwnerMetricPoint[] {
  const named = normal(section(prose(goalFile), /north[\s-]*star/i).join(" "));
  const names = [...new Set(points.map((p) => p.name))].filter(
    (n) => n !== "prediction_hit_rate",
  );
  const name = names.find((n) => named.includes(normal(n))) ?? names[0];
  return points.filter((p) => p.name === name).sort((a, b) => a.ts - b.ts);
}

/** The last reading up to the end of a local day; the first one without a date. */
export function readingBy(series: OwnerMetricPoint[], date: string): number | null {
  if (!date) return series[0]?.value ?? null;
  const [y, m, d] = date.split("-").map(Number);
  const end = new Date(y, m - 1, d + 1).getTime();
  return series.filter((p) => p.ts < end).at(-1)?.value ?? null;
}

/** A short name for an owner started from one sentence. */
export function ownerNameFromGoal(goal: string): string {
  const first = goal.trim().split(/[\n.!?;:。！？；：]/)[0].trim() || goal.trim();
  if (first.length <= 40) return first;
  const cut = first.slice(0, 40);
  const space = cut.lastIndexOf(" ");
  return (space > 16 ? cut.slice(0, space) : cut).replace(/[\s,，、]+$/, "");
}
