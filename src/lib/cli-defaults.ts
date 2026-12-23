import { api } from "@/lib/api";
import type { BackendId, CliDefaults } from "@/lib/types";

const UNKNOWN: CliDefaults = { model: null, effort: null, models: null };

/** How long a catalog counts as current. Short, because the point of a refresh
 *  is to notice a CLI upgraded (or logged in) moments ago; it only keeps
 *  repeated menu opens from spawning a probe each. */
const MAX_AGE_MS = 30_000;

/** Runtimes with no static fallback list: until the first probe answers, their
 *  model menu would be empty. Their last catalog is kept across restarts. The
 *  others are left out on purpose: the picker rewrites stale Claude ids to
 *  match the catalog, which is only safe against a live one. */
const REMEMBERED: ReadonlySet<BackendId> = new Set(["opencode", "antigravity"]);

export interface CliDefaultsStorage {
  read: (backend: BackendId) => CliDefaults | null;
  write: (backend: BackendId, value: CliDefaults) => void;
}

const storageKey = (backend: BackendId) => `cetus.cli-defaults.${backend}`;

const browserStorage: CliDefaultsStorage = {
  read: (backend) => {
    try {
      const raw = window.localStorage.getItem(storageKey(backend));
      const value = raw ? (JSON.parse(raw) as CliDefaults) : null;
      return Array.isArray(value?.models) ? value : null;
    } catch {
      return null;
    }
  },
  write: (backend, value) => {
    try {
      window.localStorage.setItem(storageKey(backend), JSON.stringify(value));
    } catch {
      // Storage full or unavailable: the next launch just probes first.
    }
  },
};

/** Stale-while-revalidate cache of what each CLI reports as its defaults and
 *  model catalog. A probe spawns the CLI and can take seconds, so readers get
 *  the last known answer at once and subscribers hear about the new one. */
export function createCliDefaultsCache(
  probe: (backend: BackendId) => Promise<CliDefaults>,
  now: () => number = Date.now,
  storage?: CliDefaultsStorage,
) {
  const values = new Map<BackendId, CliDefaults>();
  const checkedAt = new Map<BackendId, number>();
  const pending = new Map<BackendId, Promise<CliDefaults>>();
  const listeners = new Set<() => void>();
  const restored = new Set<BackendId>();

  /** Last known value, falling back once to the one saved by a previous run. */
  function current(backend: BackendId): CliDefaults | undefined {
    if (storage && REMEMBERED.has(backend) && !restored.has(backend)) {
      restored.add(backend);
      const saved = storage.read(backend);
      if (saved && !values.has(backend)) values.set(backend, saved);
    }
    return values.get(backend);
  }

  async function run(backend: BackendId): Promise<CliDefaults> {
    const previous = current(backend);
    let next: CliDefaults;
    try {
      next = await probe(backend);
      // A CLI that is mid-upgrade can't be launched and reports no catalog;
      // that must not throw away the list we already have, nor count as
      // checked: the next menu open asks again instead of staying empty.
      if (next.models) checkedAt.set(backend, now());
      else if (previous?.models) next = previous;
    } catch {
      next = previous ?? UNKNOWN;
    }
    // Same answer → same object, so subscribers don't re-render for nothing.
    if (previous && JSON.stringify(previous) === JSON.stringify(next)) {
      return previous;
    }
    values.set(backend, next);
    if (next.models && REMEMBERED.has(backend)) storage?.write(backend, next);
    listeners.forEach((listener) => listener());
    return next;
  }

  /** Ask the CLI again unless it answered within MAX_AGE_MS. Resolves to the
   *  up-to-date value. */
  function refresh(backend: BackendId): Promise<CliDefaults> {
    const running = pending.get(backend);
    if (running) return running;
    const value = current(backend);
    const checked = checkedAt.get(backend);
    if (value && checked !== undefined && now() - checked < MAX_AGE_MS) {
      return Promise.resolve(value);
    }
    const started = run(backend).finally(() => pending.delete(backend));
    pending.set(backend, started);
    return started;
  }

  return {
    peek: (backend: BackendId): CliDefaults | null => current(backend) ?? null,
    /** Last known value whatever its age, probing only when there is none. A
     *  value restored from a previous run is also rechecked in the background. */
    load: (backend: BackendId): Promise<CliDefaults> => {
      const value = current(backend);
      if (!value) return refresh(backend);
      if (value.models && !checkedAt.has(backend)) void refresh(backend);
      return Promise.resolve(value);
    },
    refresh,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The one cache every surface shares (composer, quick panel, settings,
 *  sidebar, coordinator). */
export const cliDefaults = createCliDefaultsCache(
  (backend) => api.getCliDefaults(backend),
  Date.now,
  browserStorage,
);
