import { api } from "@/lib/api";
import type { BackendId, CliDefaults } from "@/lib/types";

const UNKNOWN: CliDefaults = { model: null, effort: null, models: null };

/** How long a catalog counts as current. Short, because the point of a refresh
 *  is to notice a CLI upgraded (or logged in) moments ago; it only keeps
 *  repeated menu opens from spawning a probe each. */
const MAX_AGE_MS = 30_000;

/** Stale-while-revalidate cache of what each CLI reports as its defaults and
 *  model catalog. A probe spawns the CLI and can take seconds, so readers get
 *  the last known answer at once and subscribers hear about the new one. */
export function createCliDefaultsCache(
  probe: (backend: BackendId) => Promise<CliDefaults>,
  now: () => number = Date.now,
) {
  const values = new Map<BackendId, CliDefaults>();
  const checkedAt = new Map<BackendId, number>();
  const pending = new Map<BackendId, Promise<CliDefaults>>();
  const listeners = new Set<() => void>();

  async function run(backend: BackendId): Promise<CliDefaults> {
    const previous = values.get(backend);
    let next: CliDefaults;
    try {
      next = await probe(backend);
      // A CLI that is mid-upgrade can't be launched and reports no catalog;
      // that must not throw away the list we already have.
      if (next.models || !previous?.models) checkedAt.set(backend, now());
      else next = previous;
    } catch {
      next = previous ?? UNKNOWN;
    }
    // Same answer → same object, so subscribers don't re-render for nothing.
    if (previous && JSON.stringify(previous) === JSON.stringify(next)) {
      return previous;
    }
    values.set(backend, next);
    listeners.forEach((listener) => listener());
    return next;
  }

  /** Ask the CLI again unless it answered within MAX_AGE_MS. Resolves to the
   *  up-to-date value. */
  function refresh(backend: BackendId): Promise<CliDefaults> {
    const running = pending.get(backend);
    if (running) return running;
    const value = values.get(backend);
    const checked = checkedAt.get(backend);
    if (value && checked !== undefined && now() - checked < MAX_AGE_MS) {
      return Promise.resolve(value);
    }
    const started = run(backend).finally(() => pending.delete(backend));
    pending.set(backend, started);
    return started;
  }

  return {
    peek: (backend: BackendId): CliDefaults | null => values.get(backend) ?? null,
    /** Last known value whatever its age, probing only when there is none. */
    load: (backend: BackendId): Promise<CliDefaults> => {
      const value = values.get(backend);
      return value ? Promise.resolve(value) : refresh(backend);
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
export const cliDefaults = createCliDefaultsCache((backend) =>
  api.getCliDefaults(backend),
);
