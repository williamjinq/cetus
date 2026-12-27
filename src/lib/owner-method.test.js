import { describe, expect, test } from "bun:test";
import {
  headlineSeries, hitRate, methodSteps, ownerNameFromGoal, parseMethod, parseSettledBets, readingBy,
} from "./owner-method.ts";

const METHOD = `# Method

## Rules

1. Prefer the experiment that gives an answer
   soonest.
2. Compare with untouched pages.

## On trial

- New rule: Pick comparison pages first.
- Replaces: No written rule. I used the same pages.
- Why: No answer last time.
- Measure, and its value now: 1 of 8
- Started / check on: 2026-12-21 / 2027-01-25

## History

<!-- - 2020-01-01 kept: template -->
- 2026-10-19 kept: Compare with untouched pages.
  - Replaced: Look at the total.
  - Evidence: The total fell while the changed pages gained: 5%.
- 2026-10-26 reverted: Look every day.
  - Evidence: Nothing moved.
`;

describe("owner method", () => {
  test("reads rules, the trial and the history", () => {
    const m = parseMethod(METHOD);
    expect(m.rules).toEqual(["Prefer the experiment that gives an answer soonest.", "Compare with untouched pages."]);
    expect(m.trial).toMatchObject({ rule: "Pick comparison pages first.", started: "2026-12-21", checkOn: "2027-01-25" });
    expect(m.history.map((h) => h.outcome)).toEqual(["kept", "reverted"]);
    expect(m.history[0].evidence).toBe("The total fell while the changed pages gained: 5%.");
  });

  test("replays the rules by undoing kept changes", () => {
    const steps = methodSteps(parseMethod(METHOD));
    expect(steps.map((s) => s.kind)).toEqual(["start", "kept", "reverted", "trial"]);
    expect(steps[0].rules).toEqual(["Prefer the experiment that gives an answer soonest.", "Look at the total."]);
    expect(steps[1].rules[1]).toBe("Compare with untouched pages.");
  });

  test("the file a new owner starts with has rules and nothing on trial", () => {
    const m = parseMethod("# Method\n\n## Rules\n\n1. One.\n\n## On trial\n\nNone.\n\n```\n- New rule:\n- Replaces:\n- Started: YYYY-MM-DD\n```\n\n## History\n\nNewest last.\n");
    expect(m).toEqual({ rules: ["One."], trial: null, history: [] });
    expect(methodSteps(parseMethod(""))).toHaveLength(1);
  });

  test("counts settled bets only, in both heading styles", () => {
    const bets = parseSettledBets("```\n## <short name> — <status: running | won | lost>\n```\n## Titles (lost)\n- Check on: 2026-10-28\n## Links — won\n- Check on: 2026-11-03\n## We won customers (running)\n## Speed (inconclusive)\n");
    expect(hitRate(bets)).toEqual({ right: 1, of: 2 });
    expect(hitRate(bets, "2026-10-30")).toEqual({ right: 0, of: 1 });
  });

  test("the headline metric is the one the goal names", () => {
    const points = [{ ts: 1, name: "pages", value: 3 }, { ts: 2, name: "prediction_hit_rate", value: 50 }, { ts: 3, name: "clicks_week", value: 9 }];
    expect(headlineSeries(points, "## North-star metric\n`clicks_week` from search\n")[0].value).toBe(9);
    expect(headlineSeries(points, "")[0].name).toBe("pages");
    expect(readingBy([{ ts: 1, name: "a", value: 5 }], "")).toBe(5);
    expect(readingBy([], "2026-01-01")).toBeNull();
  });

  test("names an owner after its goal", () => {
    expect(ownerNameFromGoal("Grow stars. Repo is ~/x")).toBe("Grow stars");
    expect(ownerNameFromGoal("Grow the organic search traffic of my recipe site to 3,000")).toBe("Grow the organic search traffic of my");
    expect(ownerNameFromGoal("把网站流量做上去。仓库在 ~/x")).toBe("把网站流量做上去");
  });
});
