"use client";

/* Hallmark · pre-emit critique: P5 H5 E4 S5 R5 V4
 * genre: modern-minimal · macrostructure: Workbench · designed-as-app */
// Full-window settings screen. Renders over the whole app (sidebar included)
// as a dedicated page rather than a modal dialog, with a left section rail and
// a scrollable content pane. Opened from the sidebar, the command palette, or
// ⌘, ; closed with Back or Esc.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  Bell,
  Bot,
  ChevronRight,
  Command,
  Keyboard,
  Monitor,
  Palette,
  Search,
  Settings2,
  ShieldCheck,
  Smartphone,
  SquareSlash,
  SquareTerminal,
  X,
  type LucideIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { en as settingsEnglish } from "@/lib/i18n/messages/settings/en";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import type { Conversation } from "@/lib/types";
import { cn } from "@/lib/utils";
import { OPEN_RUNTIME_SETTINGS_EVENT } from "@/lib/runtime-settings";
import { GeneralSection } from "./sections/general";
import { RuntimesSection } from "./sections/runtimes";
import { RemoteSection } from "./sections/remote";
import { ModelsSection } from "./sections/models";
import { SlashCommandsSection } from "./sections/slash-commands";
import { NotificationsSection } from "./sections/notifications";
import { PermissionsSection } from "./sections/permissions";
import { AppearanceSection } from "./sections/appearance";
import { KeyboardShortcutsSection } from "./sections/keyboard-shortcuts";
import { LauncherSection } from "./sections/launcher";
import { ArchivedChatsSection } from "./sections/archived-chats";
import { ScreenContextSection } from "./sections/screen-context";
import { AmbientContextSection } from "./sections/ambient-context";

type SectionId =
  | "general"
  | "runtimes"
  | "remote"
  | "models"
  | "slash-commands"
  | "notifications"
  | "permissions"
  | "appearance"
  | "keyboard-shortcuts"
  | "launcher"
  | "screen"
  | "archived";

type Section = {
  id: SectionId;
  // i18n key (settings namespace), resolved at render. The section id doubles
  // as the key suffix: `nav.<id>`.
  labelKey: string;
};

// One glyph per rail entry so a dozen labels scan at a glance.
const SECTION_ICONS: Record<SectionId, LucideIcon> = {
  general: Settings2,
  runtimes: SquareTerminal,
  remote: Smartphone,
  appearance: Palette,
  "keyboard-shortcuts": Keyboard,
  notifications: Bell,
  permissions: ShieldCheck,
  models: Bot,
  "slash-commands": SquareSlash,
  launcher: Command,
  screen: Monitor,
  archived: Archive,
};

// The rail is grouped into a few labelled clusters so a dozen flat entries
// don't read as one long list. Order within a group is intentional.
// `labelKey` values are settings-namespace i18n keys resolved at render.
const SECTION_GROUPS: { labelKey: string; sections: Section[] }[] = [
  {
    labelKey: "group.general",
    sections: [
      { id: "general", labelKey: "nav.general" },
      { id: "runtimes", labelKey: "nav.runtimes" },
      { id: "remote", labelKey: "nav.remote" },
      { id: "appearance", labelKey: "nav.appearance" },
      { id: "keyboard-shortcuts", labelKey: "nav.keyboard-shortcuts" },
      { id: "notifications", labelKey: "nav.notifications" },
      { id: "permissions", labelKey: "nav.permissions" },
    ],
  },
  {
    labelKey: "group.intelligence",
    sections: [
      { id: "models", labelKey: "nav.models" },
      { id: "slash-commands", labelKey: "nav.slash-commands" },
    ],
  },
  {
    labelKey: "group.inputCapture",
    sections: [
      { id: "launcher", labelKey: "nav.launcher" },
      { id: "screen", labelKey: "nav.screen" },
    ],
  },
  {
    labelKey: "group.data",
    sections: [{ id: "archived", labelKey: "nav.archived" }],
  },
];

// Search static labels without mounting sections or loading their private data.
const SEARCH_PREFIXES: Partial<Record<SectionId, string[]>> = {
  general: ["general.", "update.", "diagnostics.", "launcher.startup."],
  runtimes: ["runtimes.", "general.cli"],
  models: ["models.", "apiKeys."],
  "slash-commands": ["slashCmd."],
  "keyboard-shortcuts": ["keyboard."],
  screen: ["screen.", "ambient."],
  archived: ["archived.", "autoArchive.", "autoDelete."],
};
const SEARCH_KEYS = Object.keys(settingsEnglish).filter((key) =>
  /\.(label|title)$/.test(key),
);

const SETTINGS_SECTION_KEY = "cetus:settingsSection";

const SECTION_IDS = new Set<SectionId>(
  SECTION_GROUPS.flatMap((group) =>
    group.sections.map((section) => section.id),
  ),
);

function readSettingsSection(): SectionId {
  if (typeof window === "undefined") return "general";
  try {
    const saved = window.localStorage.getItem(SETTINGS_SECTION_KEY);
    if (SECTION_IDS.has(saved as SectionId)) return saved as SectionId;
  } catch {}
  return "general";
}

type Props = {
  open: boolean;
  onClose: () => void;
  /** Providers that already have a key stored — fetched from the keychain. */
  storedProviders: string[];
  onSaved: () => void;
  /** Open the full-screen Screen history viewer (closes settings first). */
  onOpenHistory: () => void;
  /** Called after archived chats are deleted/restored so the sidebar refreshes.
   *  Restores include the fresh row so a hidden automation workspace can be
   *  surfaced again immediately. */
  onConversationsChanged?: (restored?: Conversation) => void;
  /** A newer version is downloaded or available: dot on the General entry. */
  updateBadge?: boolean;
};

// Memoized because the panel latches mounted after first open (hidden via CSS)
// inside the frequently-re-rendering Home component — without memo this whole
// ~5k-line subtree reconciles on every unrelated Home state change.
export const SettingsPage = memo(function SettingsPage({
  open,
  onClose,
  storedProviders,
  onSaved,
  onOpenHistory,
  onConversationsChanged,
  updateBadge,
}: Props) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const [section, setSection] = useState<SectionId>(readSettingsSection);
  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const searchIndex = useMemo(() => new Map(
    SECTION_GROUPS.flatMap((group) => group.sections.map((item) => {
      const prefixes = SEARCH_PREFIXES[item.id] ?? [`${item.id}.`];
      const keys = SEARCH_KEYS.filter((key) =>
        prefixes.some((prefix) => key.startsWith(prefix)) &&
        !(item.id === "general" && key.startsWith("general.cli")),
      );
      const text = [item.id, t(item.labelKey), settingsEnglish[item.labelKey as keyof typeof settingsEnglish],
        ...keys.flatMap((key) => [t(key), settingsEnglish[key as keyof typeof settingsEnglish]])]
        .join(" ").normalize("NFKC").toLowerCase();
      return [item.id, text] as const;
    })),
  ), [t]);
  const terms = search.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filteredGroups = SECTION_GROUPS.map((group) => ({
    ...group,
    sections: group.sections.filter((item) =>
      terms.every((term) => searchIndex.get(item.id)?.includes(term)),
    ),
  })).filter((group) => group.sections.length > 0);

  useEffect(() => {
    if (!open) setSearch("");
  }, [open]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_SECTION_KEY, section);
    } catch {}
    // A new section starts at its top; reopening the same section keeps its
    // scroll (section doesn't change on close/reopen).
    mainRef.current?.scrollTo({ top: 0 });
  }, [section]);

  useEffect(() => {
    const showRuntimeSettings = () => {
      setSearch("");
      setSection("runtimes");
    };
    window.addEventListener(OPEN_RUNTIME_SETTINGS_EVENT, showRuntimeSettings);
    return () =>
      window.removeEventListener(
        OPEN_RUNTIME_SETTINGS_EVENT,
        showRuntimeSettings,
      );
  }, []);

  // Esc clears the search first, then closes the page. Capture phase keeps it
  // scoped to Settings instead of reaching the page underneath.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (document.documentElement.dataset.hotkeyRecording === "true") return;
        e.preventDefault();
        e.stopPropagation();
        if (search) {
          setSearch("");
          searchRef.current?.focus();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose, search]);

  // Keep the panel mounted across close/reopen (hidden via CSS) instead of
  // unmounting. Section selection, scroll position, and already-loaded data all
  // persist, so reopening shows the last view instantly while the per-section
  // [open, load] effects silently refresh in the background — no null flash.
  return (
    <div
      data-window-overlay
      className={cn(
        "fixed inset-0 z-50 flex flex-col bg-background",
        !open && "hidden",
      )}
    >
      {/* `pl-20` clears the macOS traffic lights (Overlay title bar floats them
          over the top-left); the bar also doubles as a window drag handle. */}
      <header
        data-drag-region
        className="flex h-10 shrink-0 items-center gap-2 border-b border-border pl-20 pr-3"
      >
        <Button variant="ghost" size="sm" onClick={onClose} className="gap-1.5">
          <ArrowLeft className="size-4" />
          {tc("action.back")}
        </Button>
        <div className="flex min-w-0 items-center gap-1.5 text-sm">
          <span className="text-muted-foreground">{t("page.title")}</span>
          <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground/50" />
          <span className="truncate font-medium text-foreground">{t(`nav.${section}`)}</span>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav aria-label={t("page.title")} className="flex w-56 shrink-0 flex-col border-r border-sidebar-border bg-sidebar">
          <div className="relative m-2 mb-1 shrink-0">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("search.placeholder")}
              aria-label={t("search.placeholder")}
              className="h-8 pl-8 pr-8 text-sm"
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  const first = filteredGroups[0]?.sections[0];
                  if (first) setSection(first.id);
                }
              }}
            />
            {search && (
              <Button type="button" variant="ghost" size="icon-xs" aria-label={t("search.clear")}
                className="absolute right-1 top-1 text-muted-foreground"
                onClick={() => { setSearch(""); searchRef.current?.focus(); }}>
                <X aria-hidden="true" className="size-3.5" />
              </Button>
            )}
          </div>
          <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {filteredGroups.length === 0 && (
              <p role="status" className="px-3 py-6 text-center text-xs text-muted-foreground">{t("search.empty")}</p>
            )}
            {filteredGroups.map((group) => (
              <div key={group.labelKey} className="mb-3 flex flex-col gap-px last:mb-0">
                <div className="flex h-7 items-end px-2 pb-1 text-2xs font-medium text-muted-foreground">
                  {t(group.labelKey)}
                </div>
                {group.sections.map((s) => {
                  const active = section === s.id;
                  const Icon = SECTION_ICONS[s.id];
                  return (
                    <button
                      key={s.id}
                      data-testid={`nav-${s.id}`}
                      aria-current={active ? "page" : undefined}
                      type="button"
                      onClick={() => setSection(s.id)}
                      className={cn(
                        "flex h-[30px] w-full items-center gap-2 rounded-md px-2 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 motion-reduce:transition-none",
                        active
                          ? "bg-sidebar-accent font-medium text-sidebar-foreground"
                          : "text-sidebar-foreground/75 hover:bg-sidebar-foreground/[0.06] hover:text-sidebar-foreground",
                      )}
                    >
                      <Icon
                        aria-hidden="true"
                        className={cn(
                          "size-4 shrink-0",
                          active ? "text-sidebar-foreground" : "text-muted-foreground",
                        )}
                      />
                      <span className="truncate">{t(s.labelKey)}</span>
                      {updateBadge && s.id === "general" && (
                        <span
                          aria-hidden="true"
                          className="ml-auto size-1.5 rounded-full bg-primary"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </nav>
        <main ref={mainRef} className="scrollbar-slim min-w-0 flex-1 overflow-y-auto bg-background">
          <div className="mx-auto w-full max-w-[44rem] px-8 pt-9 pb-12">
            {section === "general" ? (
              <GeneralSection />
            ) : section === "runtimes" ? (
              <RuntimesSection />
            ) : section === "remote" ? (
              <RemoteSection />
            ) : section === "models" ? (
              <ModelsSection
                open={open}
                storedProviders={storedProviders}
                onSaved={onSaved}
              />
            ) : section === "slash-commands" ? (
              <SlashCommandsSection open={open} />
            ) : section === "notifications" ? (
              <NotificationsSection />
            ) : section === "permissions" ? (
              <PermissionsSection open={open} />
            ) : section === "appearance" ? (
              <AppearanceSection />
            ) : section === "keyboard-shortcuts" ? (
              <KeyboardShortcutsSection />
            ) : section === "launcher" ? (
              <LauncherSection />
            ) : section === "archived" ? (
              <ArchivedChatsSection
                open={open}
                onConversationsChanged={onConversationsChanged}
              />
            ) : (
              <>
                <ScreenContextSection onOpenHistory={onOpenHistory} />
                <div className="mt-10">
                  <AmbientContextSection />
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
});

export { updateDownloadPercent } from "./update-progress";
