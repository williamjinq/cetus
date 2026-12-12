import { describe, expect, test } from "bun:test";
import { createCliDefaultsCache } from "./cli-defaults.ts";

const reply = (...ids) => ({
  model: null,
  effort: null,
  models: ids.map((id) => ({ id, label: id })),
});

function setup() {
  const s = { time: 0, probes: 0, answer: async () => reply("old"), notified: 0 };
  s.cache = createCliDefaultsCache(
    () => {
      s.probes++;
      return s.answer();
    },
    () => s.time,
  );
  s.cache.subscribe(() => s.notified++);
  return s;
}

describe("CLI defaults cache", () => {
  test("serves the old list while a refresh picks up an upgraded CLI", async () => {
    const s = setup();
    await s.cache.load("codex");
    s.time = 60_000;
    s.answer = async () => reply("new", "old");
    const refreshing = s.cache.refresh("codex");
    expect(s.cache.peek("codex")).toEqual(reply("old"));
    await refreshing;
    expect(s.cache.peek("codex")).toEqual(reply("new", "old"));
    expect(s.notified).toBe(2);
  });

  test("shares a running probe and skips one right after it", async () => {
    const s = setup();
    await Promise.all([s.cache.load("codex"), s.cache.refresh("codex")]);
    await s.cache.refresh("codex");
    expect(s.probes).toBe(1);
  });

  test("an unchanged answer keeps the same object and stays quiet", async () => {
    const s = setup();
    const first = await s.cache.load("codex");
    s.time = 60_000;
    expect(await s.cache.refresh("codex")).toBe(first);
    expect(s.notified).toBe(1);
  });

  test("a failed probe keeps the last list and is retried at once", async () => {
    const s = setup();
    await s.cache.load("codex");
    s.time = 60_000;
    s.answer = () => {
      throw new Error("mid-upgrade");
    };
    expect(await s.cache.refresh("codex")).toEqual(reply("old"));
    s.answer = async () => ({ model: null, effort: null, models: null });
    expect(await s.cache.refresh("codex")).toEqual(reply("old"));
    s.answer = async () => reply("new");
    expect(await s.cache.refresh("codex")).toEqual(reply("new"));
  });
});
