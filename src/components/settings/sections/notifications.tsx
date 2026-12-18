"use client";

/* Hallmark · pre-emit critique: P5 H5 E4 S5 R5 V4
 * genre: modern-minimal · macrostructure: Workbench · designed-as-app */
// Full-window settings screen. Renders over the whole app (sidebar included)
// as a dedicated page rather than a modal dialog, with a left section rail and
// a scrollable content pane. Opened from the sidebar, the command palette, or
// ⌘, ; closed with Back or Esc.
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import {
  NOTIFY_EVENTS,
  NOTIFY_SOUNDS,
  type NotifySound,
  ensurePermission,
  refreshPermission,
  useNotificationPrefs,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";
import {
  SectionHeading,
  SettingsGroup,
  SettingsGroupLabel,
  SettingsRow,
  ToggleRow,
} from "../settings-controls";

// =============================================================================
// Notifications
// =============================================================================

export function NotificationsSection() {
  const { t } = useTranslation("settings");
  const {
    enabled,
    muteWhenFocused,
    sound,
    events,
    permissionGranted,
    setEnabled,
    setMuteWhenFocused,
    setSound,
    setEvent,
  } = useNotificationPrefs();

  // Sync the cached permission state when the section opens.
  useEffect(() => {
    refreshPermission().catch(() => {});
  }, []);

  async function onToggleEnabled(v: boolean) {
    setEnabled(v);
    // Turning it on is the natural moment to ask for OS permission.
    if (v) await ensurePermission();
  }

  function onPickSound(v: NotifySound) {
    setSound(v);
    // Let the pick be heard right away; default and none have no file to play.
    api.playNotificationSound(v).catch(() => {});
  }

  const blocked = enabled && permissionGranted === false;

  return (
    <section>
      <SectionHeading
        title={t("notifications.title")}
        description={t("notifications.description")}
      />

      <SettingsGroup className="mt-6">
        <ToggleRow
          id="notif-enabled"
          label={t("notifications.enable.label")}
          description={t("notifications.enable.description")}
          checked={enabled}
          onCheckedChange={onToggleEnabled}
        />
      </SettingsGroup>

      {blocked && (
        <div className="mt-3 flex items-center justify-between gap-3 rounded-md border border-warning/50 bg-warning/5 px-3 py-2 text-xs text-warning">
          <span>{t("notifications.blocked")}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => ensurePermission()}
          >
            {t("notifications.recheck")}
          </Button>
        </div>
      )}

      <div className="mt-6">
        <SettingsGroupLabel>{t("notifications.notifyAbout")}</SettingsGroupLabel>
        <SettingsGroup
          className={cn(!enabled && "pointer-events-none opacity-50")}
        >
          {NOTIFY_EVENTS.map((evt) => (
            <ToggleRow
              key={evt.id}
              id={`notif-${evt.id}`}
              label={t(evt.labelKey)}
              description={t(evt.descriptionKey)}
              checked={events[evt.id]}
              onCheckedChange={(v) => setEvent(evt.id, v)}
              disabled={!enabled}
            />
          ))}
        </SettingsGroup>
      </div>

      <div className="mt-6">
        <SettingsGroupLabel>{t("notifications.behavior")}</SettingsGroupLabel>
        <SettingsGroup
          className={cn(!enabled && "pointer-events-none opacity-50")}
        >
          <SettingsRow
            htmlFor="notif-sound"
            label={t("notifications.sound.label")}
            description={t("notifications.sound.description")}
            control={
            <Select
              value={sound}
              onValueChange={(v) => onPickSound(v as NotifySound)}
              disabled={!enabled}
            >
              <SelectTrigger id="notif-sound" className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NOTIFY_SOUNDS.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.label ?? t(`notifications.sound.${s.id}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            }
          />
          <ToggleRow
            id="notif-mute-focused"
            label={t("notifications.mute.label")}
            description={t("notifications.mute.description")}
            checked={muteWhenFocused}
            onCheckedChange={setMuteWhenFocused}
            disabled={!enabled}
          />
        </SettingsGroup>
      </div>
    </section>
  );
}
