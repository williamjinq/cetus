import { convertFileSrc } from "@/lib/host/core";
import { isRemote } from "@/lib/remote-hosts";

/**
 * Payload of a delivered file (`cetus artifact`), in a tool result's `details`.
 */
export interface ArtifactDetails {
  kind: "artifact";
  artifactKind: "image" | "video" | "audio" | "pdf" | "markdown" | "html" | "text" | "other";
  path: string;
  /** Immutable CoW snapshot captured at delivery time so previews survive
   *  moving, overwriting, or deleting the original workspace file. */
  snapshotPath?: string | null;
  name: string;
  mimeType: string;
  caption: string | null;
  sizeBytes: number;
}

export function isArtifactDetails(d: unknown): d is ArtifactDetails {
  return !!d && typeof d === "object" && (d as { kind?: string }).kind === "artifact";
}

/** Runtime adapters may attach one artifact directly or a collection alongside
 * provider-specific details. Keep that transport shape out of rendering code. */
export function artifactsFromDetails(details: unknown): ArtifactDetails[] {
  if (isArtifactDetails(details)) return [details];
  if (!details || typeof details !== "object") return [];
  const value = details as { kind?: string; artifacts?: unknown };
  if (value.kind === "artifact_collection" && Array.isArray(value.artifacts)) {
    return value.artifacts.filter(isArtifactDetails);
  }
  if (value.artifacts !== undefined) return artifactsFromDetails(value.artifacts);
  return [];
}

/** Best path for reading/previewing an artifact: prefer its delivery-time
 *  snapshot so historical cards stay faithful even if the original file moved
 *  or was overwritten. */
export function artifactPreviewPath(artifact: Pick<ArtifactDetails, "path" | "snapshotPath">): string {
  return artifact.snapshotPath || artifact.path;
}

/** Secondary path to try if `artifactPreviewPath` fails to load (e.g. a
 *  snapshot directory was purged while the workspace file still exists). */
export function artifactFallbackPath(artifact: Pick<ArtifactDetails, "path" | "snapshotPath">): string | null {
  return artifact.snapshotPath && artifact.snapshotPath !== artifact.path ? artifact.path : null;
}

/** Stable identity for an artifact delivery in preview navigation. Distinct
 *  snapshots of the same workspace path stay separately navigable. */
export function artifactKey(artifact: Pick<ArtifactDetails, "path" | "snapshotPath">): string {
  return artifact.snapshotPath || artifact.path;
}

/** asset:// URL for an absolute local path — streams without bouncing through Rust. */
export function artifactUrl(path: string): string {
  return convertFileSrc(path);
}

/** Bigger images on another Mac show a small version in the chat; the viewer
 *  loads the original. */
const REMOTE_PREVIEW_OVER = 400 * 1024;

export function artifactCardUrl(path: string, sizeBytes: number): string {
  const url = artifactUrl(path);
  return isRemote(path) && sizeBytes > REMOTE_PREVIEW_OVER ? `${url}?preview` : url;
}

/** Files on another Mac past this wait for a click instead of loading with
 *  the chat. */
const REMOTE_AUTOLOAD_MAX = 5 * 1024 * 1024;

export function loadsOnClick(a: Pick<ArtifactDetails, "path" | "sizeBytes" | "artifactKind">): boolean {
  return isRemote(a.path) && a.artifactKind !== "image" && a.sizeBytes > REMOTE_AUTOLOAD_MAX;
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
