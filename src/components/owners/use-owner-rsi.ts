"use client";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import {
  headlineSeries,
  methodSteps,
  parseMethod,
  type MethodStep,
  type OwnerMethod,
} from "@/lib/owner-method";
import type { OwnerMetricPoint } from "@/lib/types";

export interface OwnerRsi {
  method: OwnerMethod;
  steps: MethodStep[];
  /** The goal's own metric, oldest first. */
  series: OwnerMetricPoint[];
  /** METHOD.md exists but could not be read. */
  error: string | null;
}

/** An owner's improvement record, read from its home. Null while loading.
 *  Refetches when `version` changes. */
export function useOwnerRsi(ownerId: string, version: string): OwnerRsi | null {
  const [raw, setRaw] = useState<{
    files: [string, string];
    points: OwnerMetricPoint[];
    error: string | null;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    let error: string | null = null;
    // A missing file reads as empty; one bad file must not hide the rest.
    const read = (name: string) =>
      api.readOwnerFile(ownerId, name).catch((e) => {
        if (name === "METHOD.md") error = String(e);
        return "";
      });
    Promise.all([
      read("METHOD.md"),
      read("GOAL.md"),
      api.ownerMetrics(ownerId).catch(() => [] as OwnerMetricPoint[]),
    ]).then(([method, goal, points]) => {
      if (alive) setRaw({ files: [method, goal], points, error });
    });
    return () => {
      alive = false;
    };
  }, [ownerId, version]);

  return useMemo(() => {
    if (!raw) return null;
    const method = parseMethod(raw.files[0]);
    return {
      method,
      steps: methodSteps(method),
      series: headlineSeries(raw.points, raw.files[1]),
      error: raw.error,
    };
  }, [raw]);
}
