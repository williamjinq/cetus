import { beforeEach, expect, test } from "bun:test";
import {
  loadBackendChoice,
  loadCetusRuntimeChoice,
  loadCliTuningChoice,
  saveBackendChoice,
  saveCetusRuntimeChoice,
} from "./backend-choice.ts";

beforeEach(() => {
  const data = new Map();
  globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, String(v)),
  };
});

test("a remembered pick of the retired built-in agent counts as no pick", () => {
  localStorage.setItem(
    "cetus:lastBackendChoice",
    JSON.stringify({ backend: "pi", cliChoices: { codex: { model: "m", effort: "high" } } }),
  );
  expect(loadBackendChoice()).toBeNull();
  // Other runtimes keep their own tuning, also after the next save.
  saveBackendChoice({ backend: "claude-code", cliModel: "opus", cliEffort: "" });
  expect(loadCliTuningChoice("codex")).toEqual({ model: "m", effort: "high" });
  expect(loadBackendChoice()).toEqual({ backend: "claude-code", cliModel: "opus", cliEffort: "" });
});

test("a folder's composer remembers a direct runtime until it is back on the manager", () => {
  const pick = { backend: "codex", cliModel: "m", cliEffort: "low" };
  saveCetusRuntimeChoice("/repo", pick);
  expect(loadCetusRuntimeChoice("/repo")).toEqual(pick);
  saveCetusRuntimeChoice("/repo", null);
  expect(loadCetusRuntimeChoice("/repo")).toBeNull();
});
