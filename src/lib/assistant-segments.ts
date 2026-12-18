import { toolActivityStatus } from "./tool-status";
import { artifactsFromDetails } from "./artifact";
import type { RenderedBlock, RenderedMessage } from "./types";

export type ProcessBlock = Extract<RenderedBlock, { kind: "thinking" | "tool_use" }>;
export type AssistantSegment =
  | {
      type: "activity";
      key: string;
      steps: ProcessBlock[];
      stepKeys: string[];
      durationMs: number;
      startedAt: number;
      trailing: boolean;
    }
  | { type: "answer"; key: string; block: RenderedBlock };

/** Codex delegated work is visible inline while it runs. */
export function isCodexAgentCard(block: RenderedBlock): boolean {
  if (block.kind !== "tool_use" || block.name !== "Agent") return false;
  const args = block.args;
  return !!args && typeof args === "object" && "threadId" in args && typeof args.threadId === "string";
}

/** A coordinator's successful thread_start / thread_send: shown as a thread
 *  card, never folded into steps. */
function isThreadCard(b: RenderedBlock): boolean {
  return b.kind === "tool_use" && (b.name === "thread_start" || b.name === "thread_send") &&
    !!b.result && !b.result.isError;
}

function isProcess(b: RenderedBlock, live: boolean): b is ProcessBlock {
  return b.kind === "thinking" || (b.kind === "tool_use" && !isThreadCard(b) &&
    !(isCodexAgentCard(b) && (live || toolActivityStatus(b) === "running")) &&
    !(b.result && artifactsFromDetails(b.result.details).length > 0));
}

/** A file delivered again later in the same turn (a rebuilt zip, or a
 *  generated image the runtime already showed that the agent then also
 *  sends with `cetus artifact`) keeps only its last card. */
function dropResentArtifacts<T extends { b: RenderedBlock }>(flat: T[]): T[] {
  const later = new Set<string>();
  const keep = flat.map(() => true);
  for (let i = flat.length - 1; i >= 0; i--) {
    const b = flat[i].b;
    if (b.kind !== "tool_use" || !b.result) continue;
    const paths = artifactsFromDetails(b.result.details).map((a) => a.path);
    if (paths.length === 0) continue;
    if (paths.every((path) => later.has(path))) keep[i] = false;
    for (const path of paths) later.add(path);
  }
  return flat.filter((_, i) => keep[i]);
}

/** One display policy for pi, Claude Code, Codex and every ACP backend.
 * Only process folds: thinking and tool calls group into collapsed runs.
 * Text the agent writes is addressed to the user, so it is never folded —
 * narration between tool runs stays visible and splits the runs around it.
 * Failed and unfinished attempts fold like successful steps; every run
 * starts collapsed. Artifacts are barriers: folding must never reorder
 * activity across them. Keys follow source blocks, not live state. */
export function buildAssistantSegments(messages: RenderedMessage[], live: boolean): AssistantSegment[] {
  const flat = dropResentArtifacts(messages.flatMap((m) => m.blocks.flatMap((b, index) => {
    if ((b.kind === "thinking" || b.kind === "text") && !b.text.trim() && !b.streaming) return [];
    return [{ b, key: `${m.key}:${index}`, at: m.createdAt }];
  })));

  const segments: AssistantSegment[] = [];
  let run: Extract<AssistantSegment, { type: "activity" }> | null = null;
  const closeRun = (at?: number) => {
    if (run && at !== undefined) run.durationMs = Math.max(run.durationMs, at - run.startedAt);
    run = null;
  };
  for (const { b, key, at } of flat) {
    if (!isProcess(b, live)) {
      closeRun(at);
      segments.push({ type: "answer", key, block: b });
      continue;
    }
    // Every run starts collapsed; only visible content splits runs.
    if (!run) {
      run = { type: "activity", key, steps: [], stepKeys: [], startedAt: at, durationMs: 0, trailing: false };
      segments.push(run);
    }
    const end = Math.max(run.startedAt + run.durationMs, at);
    run.startedAt = Math.min(run.startedAt, at);
    run.durationMs = end - run.startedAt;
    run.steps.push(b);
    run.stepKeys.push(key);
  }
  const last = segments.at(-1);
  if (last?.type === "activity") last.trailing = true;
  return segments;
}
