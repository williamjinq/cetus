"use client";
// A "press keys to record" field for the global summon hotkey, à la
// Raycast/Alfred. Click to arm, press a modifier plus a key, and it commits a
// platform-native accelerator string the backend can register.
// The ✕ clears it; Esc cancels recording without changing anything.

import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import {
  acceleratorFromEvent,
  shortcutChips,
} from "@/lib/keyboard-shortcuts";

export function HotkeyRecorder({
  value,
  onChange,
  placeholder,
  recordingLabel,
  clearLabel,
  disabled,
}: {
  value: string;
  onChange: (accelerator: string) => void;
  placeholder: string;
  recordingLabel: string;
  clearLabel: string;
  disabled?: boolean;
}) {
  const [recording, setRecording] = useState(false);
  const recordingRef = useRef(recording);
  recordingRef.current = recording;

  const stop = useCallback(() => setRecording(false), []);

  useEffect(() => {
    if (!recording) return;
    document.documentElement.dataset.hotkeyRecording = "true";
    const onKeyDown = (e: KeyboardEvent) => {
      // Swallow the chord so it can't fire an app shortcut while recording.
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        stop();
        return;
      }
      const accel = acceleratorFromEvent(e);
      if (accel) {
        onChange(accel);
        stop();
      }
    };
    // Capture phase so we win over any app-level key handlers.
    window.addEventListener("keydown", onKeyDown, true);
    // Bailing out if focus leaves keeps a half-recorded field from getting stuck.
    const onBlur = () => stop();
    window.addEventListener("blur", onBlur);
    return () => {
      delete document.documentElement.dataset.hotkeyRecording;
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [recording, onChange, stop]);

  const parts = value ? shortcutChips(value) : [];

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setRecording((r) => !r)}
        className={cn(
          // Tactile key-cap field (same lip + press as an outline Button).
          "tactile flex h-8 min-w-[7rem] items-center justify-center gap-1 rounded-md px-2.5 text-xs font-medium outline-none transition-[background-color,border-color,box-shadow,transform] duration-150 ease-out focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none",
          recording
            ? "border-ring/70 bg-primary/8 text-primary ring-3 ring-ring/25"
            : "border-border bg-background text-foreground hover:bg-muted dark:bg-input/30 dark:hover:bg-input/50",
          disabled && "cursor-not-allowed opacity-50",
        )}
      >
        {recording ? (
          <span className="text-muted-foreground">{recordingLabel}</span>
        ) : parts.length > 0 ? (
          <KbdGroup>
            {parts.map((p, i) => (
              <Kbd key={i} className="h-5 min-w-5 px-1.5 text-xs text-foreground">
                {p}
              </Kbd>
            ))}
          </KbdGroup>
        ) : (
          <span className="text-muted-foreground">{placeholder}</span>
        )}
      </button>
      {value && !recording && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          aria-label={clearLabel}
          title={clearLabel}
          onClick={() => onChange("")}
          className="size-7 text-muted-foreground"
        >
          <X className="size-3.5" />
        </Button>
      )}
    </div>
  );
}
