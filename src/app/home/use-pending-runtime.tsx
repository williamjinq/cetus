"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { BackendId } from "@/lib/types";
import {
  DEFAULT_BACKEND,
  matchRuntimePreset,
  useCliAgentSettings,
} from "@/lib/runtime-settings";
import { type RuntimeSwitchTarget } from "@/components/chat/backend-picker";
import { api } from "@/lib/api";
import { loadBackendChoice, saveBackendChoice } from "@/lib/backend-choice";

export function usePendingRuntime({ activeId }: { activeId: string | null }) {
  // Backend + CLI model/effort chosen on the hero composer before a
  // conversation exists; applied to the conversation minted on first send.
  // Sticky across sessions (shared with the quick launcher) via
  // "cetus:lastBackendChoice".
  const [pendingBackend, setPendingBackend] = useState<BackendId>(DEFAULT_BACKEND);
  const [pendingCliModel, setPendingCliModel] = useState("");
  const [pendingCliEffort, setPendingCliEffort] = useState("");
  const onPendingTuningChange = useCallback((model: string, effort: string) => {
    setPendingCliModel(model);
    setPendingCliEffort(effort);
  }, []);
  // ⌃1…⌃9 runtime selection: the request rides a token down to the
  // BackendPicker, which holds it as pending composer state until send, using
  // the same token pattern as focusToken/quoteRequest. Preset slots carry
  // their fixed model/effort along.
  const [backendSwitch, setBackendSwitch] = useState<
    ({ token: number } & RuntimeSwitchTarget) | null
  >(null);
  const backendSwitchToken = useRef(0);
  const requestBackendSwitch = useCallback((target: RuntimeSwitchTarget) => {
    backendSwitchToken.current += 1;
    setBackendSwitch({ token: backendSwitchToken.current, ...target });
  }, []);
  useEffect(() => {
    const savedBackend = loadBackendChoice();
    if (savedBackend) {
      setPendingBackend(savedBackend.backend);
      setPendingCliModel(savedBackend.cliModel);
      setPendingCliEffort(savedBackend.cliEffort);
    } else {
      api.getDefaultRuntime().then(setPendingBackend).catch(console.error);
    }
  }, []);
  // Persist the new-chat runtime choice on every change past hydration. A selection that matches
  // a preset is saved as that preset, so it never overwrites the runtime's
  // own sticky tuning — the plain runtime row keeps its separate choice.
  const cliAgentSettings = useCliAgentSettings();
  const backendChoiceHydrated = useRef(false);
  useEffect(() => {
    if (!backendChoiceHydrated.current) {
      backendChoiceHydrated.current = true;
      return;
    }
    // The settings arriving async also re-run this effect; skip no-op saves
    // so re-hydrated values aren't misclassified before the preset list loads.
    const stored = loadBackendChoice();
    if (
      stored?.backend === pendingBackend &&
      stored.cliModel === pendingCliModel &&
      stored.cliEffort === pendingCliEffort
    ) {
      return;
    }
    saveBackendChoice(
      {
        backend: pendingBackend,
        cliModel: pendingCliModel,
        cliEffort: pendingCliEffort,
      },
      matchRuntimePreset(
        cliAgentSettings.runtimePresets,
        pendingBackend,
        pendingCliModel,
        pendingCliEffort,
      )?.id,
    );
  }, [pendingBackend, pendingCliModel, pendingCliEffort, cliAgentSettings]);
  useEffect(() => {
    if (activeId !== null) return;
    // Existing-chat CLI picks update the stored per-runtime tuning. Refresh
    // the hero too, otherwise it keeps the values from before that chat.
    const savedBackend = loadBackendChoice();
    if (savedBackend) {
      setPendingBackend(savedBackend.backend);
      setPendingCliModel(savedBackend.cliModel);
      setPendingCliEffort(savedBackend.cliEffort);
    }
  }, [activeId]);
  return {
    requestBackendSwitch,
    pendingBackend,
    pendingCliModel,
    pendingCliEffort,
    setPendingBackend,
    onPendingTuningChange,
    backendSwitch,
  };
}
