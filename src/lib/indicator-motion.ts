/**
 * Perpetual indicators (spinner, status shimmer) run for whole agent turns.
 * They animate `transform` only, so the compositor carries them with no style
 * or paint per frame, and they step on one shared 30fps grid: a window is
 * redrawn whenever anything in it moves, and loops that turn over on the same
 * instants cost thirty frames a second between them, however many there are.
 *
 * Declared through the Web Animations API rather than `@keyframes`: a CSS
 * animation fires `animationiteration`, which React listens for at the root,
 * so every cycle of every loop would wake the main thread.
 */
export const INDICATOR_STEP_MS = 1000 / 30;

// Every loop counts from this one point of the document timeline, so all of
// them share a phase wherever and whenever they mounted. It sits 2.5µs off
// zero so no step boundary lands exactly on a frame's whole-microsecond
// timestamp, where rounding could put two loops on consecutive frames.
const GRID_ORIGIN_MS = 0.0025;

interface Loop {
  animation: Animation;
  onScreen: boolean;
}

const loops = new Map<Element, Loop>();
let observer: IntersectionObserver | null = null;
let reducedMotion: MediaQueryList | null = null;

function sync(loop: Loop) {
  const moving =
    loop.onScreen && document.visibilityState === "visible" && !reducedMotion?.matches;
  // Assigning the start time (re)starts the loop in phase; cancelling drops
  // it back to the element's resting frame and releases its layer.
  if (moving) loop.animation.startTime = GRID_ORIGIN_MS;
  else loop.animation.cancel();
}

function syncAll() {
  for (const loop of loops.values()) sync(loop);
}

function watch() {
  if (observer) return observer;
  reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  reducedMotion.addEventListener("change", syncAll);
  document.addEventListener("visibilitychange", syncAll);
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const loop = loops.get(entry.target);
      if (!loop) continue;
      loop.onScreen = entry.isIntersecting;
      sync(loop);
    }
  });
  return observer;
}

/**
 * A ref callback that repeats `keyframes` on its element while it is on
 * screen, the window is visible and motion is allowed. `periodMs` is rounded
 * to a whole number of grid steps; give the first keyframe a `steps(n)` easing
 * from `indicatorSteps` so each position holds for exactly one step.
 */
export function indicatorLoop(keyframes: Keyframe[], periodMs: number) {
  const duration = indicatorSteps(periodMs) * INDICATOR_STEP_MS;
  return (element: Element | null) => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const animation = new Animation(
      new KeyframeEffect(element, keyframes, { duration, iterations: Infinity }),
      document.timeline,
    );
    loops.set(element, { animation, onScreen: false });
    watch().observe(element);
    return () => {
      observer?.unobserve(element);
      loops.delete(element);
      animation.cancel();
    };
  };
}

/** The whole number of grid steps closest to `periodMs`. */
export function indicatorSteps(periodMs: number): number {
  return Math.max(1, Math.round(periodMs / INDICATOR_STEP_MS));
}
