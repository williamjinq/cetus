"use client";

import { Kbd } from "@/components/ui/kbd";
import type { RuntimeEntry } from "@/lib/runtime-settings";
import type { Dispatch, SetStateAction, RefObject } from "react";
import {
  ArrowUp,
  Square,
  Paperclip,
  X,
  File as FileIcon,
  Terminal,
  Radar,
  CornerDownRight,
} from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { formatBytes } from "@/lib/artifact";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ModelPicker } from "@/components/chat/model-picker";
import {
  BackendPicker,
  nextRuntimeTarget,
  type RuntimeSwitchTarget,
} from "@/components/chat/backend-picker";
import { WorkspacePicker } from "@/components/chat/workspace-picker";
import { SlashMenu, type SlashItem } from "@/components/chat/slash-menu";
import {
  SlashCommandDialog,
  type EditableSlashCommand,
} from "@/components/chat/slash-command-dialog";
import {
  MentionMenu,
  nextMentionTab,
  type MentionTab,
} from "@/components/chat/mention-menu";
import { MentionHighlight } from "@/components/chat/mention-highlight";
import {
  mentionToken,
  type MentionItem,
  type MentionRef,
} from "@/lib/mentions";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import type { BackendId, ModelChoice } from "@/lib/types";
import { LONG_PASTE_CHARS, composerControlClass } from "./composer-utils";
import { GitBranchIndicator } from "./git-branch-indicator";
import {
  ComposerAttachment,
  ImageAttachment,
  ComposerRuntimeSelection,
} from "./composer";

/** Round primary action (send / stop / run) nested in the frame's corner.
 *  Inherits the Button key-cap lip (ui/button.tsx): it sinks as the lip
 *  collapses on press. Kept small (28px) for Linear-style density. */
const PRIMARY_DISC =
  "size-7 shrink-0 rounded-full transition-[background-color,color,opacity,box-shadow,transform] duration-150";
/** Disabled send reads as a flat grey disc (no lip), not a faded brand
 *  button that still looks clickable. */
const SEND_DISC =
  "disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none";

export function renderComposer({
  rootRef,
  suggestion,
  streaming,
  bashMode,
  backend,
  isDragging,
  variant,
  t,
  slashVisible,
  slashItems,
  slashIdx,
  applySlash,
  setSlashActive,
  setEditingCommand,
  setNewCommandSeed,
  slashQuery,
  setCommandDialogOpen,
  closeSlash,
  commandDialogOpen,
  editingCommand,
  newCommandSeed,
  slashStart,
  text,
  updateText,
  stepHistory,
  taRef,
  slashSuppress,
  setSlashOpen,
  mentionVisible,
  mentionTab,
  setMentionTab,
  setMentionActive,
  mentionItems,
  mentionIdx,
  filesWanted,
  mentionFilesLoading,
  applyMention,
  quote,
  updateQuote,
  attachments,
  setPreviewImage,
  removeAttachment,
  previewImage,
  highlightRef,
  mentionLabels,
  mentionSuppress,
  syncSlash,
  syncMention,
  addFiles,
  insertTextAtCaret,
  mentionRefs,
  closeMention,
  onRequestBackendSwitch,
  runtimeEntries,
  enabledBackendIds,
  conversationId,
  cliTuning,
  pendingCliModel,
  pendingCliEffort,
  submit,
  withFocusHint,
  placeholder,
  onQueue,
  heroPlaceholder,
  disabled,
  attachError,
  fileInputRef,
  workspaceDir,
  defaultWorkspace,
  onWorkspaceChange,
  pendingBackend,
  onPendingTuningChange,
  backendSwitch,
  cliTuningOpen,
  setCliTuningOpen,
  onRuntimeTuningChange,
  setBackend,
  setRuntimeReady,
  onPendingBackendChange,
  modelChoice,
  onModelChange,
  ambientAvailable,
  toggleAmbient,
  ambientOn,
  bashCommand,
  onAbort,
}: {
  rootRef: RefObject<HTMLDivElement | null>;
  suggestion: string | undefined;
  streaming: boolean | undefined;
  bashMode: boolean;
  backend: BackendId;
  isDragging: boolean;
  variant: "hero" | "docked";
  t: (key: string, vars?: Record<string, string | number>) => string;
  slashVisible: boolean;
  slashItems: SlashItem[];
  slashIdx: number;
  applySlash: (item: SlashItem) => void;
  setSlashActive: Dispatch<SetStateAction<number>>;
  setEditingCommand: Dispatch<SetStateAction<EditableSlashCommand | null>>;
  setNewCommandSeed: Dispatch<SetStateAction<string>>;
  slashQuery: string;
  setCommandDialogOpen: Dispatch<SetStateAction<boolean>>;
  closeSlash: () => void;
  commandDialogOpen: boolean;
  editingCommand: EditableSlashCommand | null;
  newCommandSeed: string;
  slashStart: number;
  text: string;
  updateText: (v: string) => void;
  stepHistory: (
    direction: "up" | "down",
    selectionStart: number,
    selectionEnd: number,
  ) => number | null;
  taRef: RefObject<HTMLTextAreaElement | null>;
  slashSuppress: RefObject<boolean>;
  setSlashOpen: Dispatch<SetStateAction<boolean>>;
  mentionVisible: boolean;
  mentionTab: MentionTab;
  setMentionTab: Dispatch<SetStateAction<MentionTab>>;
  setMentionActive: Dispatch<SetStateAction<number>>;
  mentionItems: MentionItem[];
  mentionIdx: number;
  filesWanted: boolean;
  mentionFilesLoading: boolean;
  applyMention: (item: MentionItem | undefined) => void;
  quote: string;
  updateQuote: (v: string) => void;
  attachments: ComposerAttachment[];
  setPreviewImage: Dispatch<SetStateAction<ImageAttachment | null>>;
  removeAttachment: (i: number) => void;
  previewImage: ImageAttachment | null;
  highlightRef: RefObject<HTMLDivElement | null>;
  mentionLabels: string[];
  mentionSuppress: RefObject<boolean>;
  syncSlash: () => void;
  syncMention: () => void;
  addFiles: (
    files: FileList | File[],
    pathHints?: Map<string, string>,
  ) => Promise<void>;
  insertTextAtCaret: (insert: string) => void;
  mentionRefs: MentionRef[];
  closeMention: () => void;
  onRequestBackendSwitch: ((target: RuntimeSwitchTarget) => void) | undefined;
  runtimeEntries: RuntimeEntry[];
  enabledBackendIds: ReadonlySet<BackendId>;
  conversationId: string | null | undefined;
  cliTuning: { model: string; effort: string };
  pendingCliModel: string | undefined;
  pendingCliEffort: string | undefined;
  submit: () => Promise<void>;
  withFocusHint: (base: string) => string;
  placeholder: string | undefined;
  onQueue:
    | ((
        text: string,
        attachments: ComposerAttachment[],
        runtime?: ComposerRuntimeSelection,
      ) => void)
    | undefined;
  heroPlaceholder: string;
  disabled: boolean | undefined;
  attachError: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
  workspaceDir: string | null;
  defaultWorkspace: string;
  onWorkspaceChange: (dir: string) => void;
  pendingBackend: BackendId | undefined;
  onPendingTuningChange: ((model: string, effort: string) => void) | undefined;
  backendSwitch: ({ token: number } & RuntimeSwitchTarget) | null | undefined;
  cliTuningOpen: boolean;
  setCliTuningOpen: Dispatch<SetStateAction<boolean>>;
  onRuntimeTuningChange: (model: string, effort: string) => void;
  setBackend: Dispatch<SetStateAction<BackendId>>;
  setRuntimeReady: Dispatch<SetStateAction<boolean>>;
  onPendingBackendChange: ((backend: BackendId) => void) | undefined;
  modelChoice: ModelChoice;
  onModelChange: (next: ModelChoice) => void;
  ambientAvailable: boolean;
  toggleAmbient: () => void;
  ambientOn: boolean;
  bashCommand: string;
  onAbort: () => void;
}) {
  return (
    <div
      ref={rootRef}
      data-chat-composer
      // Claims drops made anywhere in the window; FileDropHost delivers them
      // here. There are no HTML5 drag handlers on purpose — the host's
      // drag-drop events capture OS file drags at the window level.
      data-file-drop-target
      data-backend={backend}
      className={cn(
        "relative rounded-2xl border",
        "transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none",
        // The frame stays neutral for every runtime (the picker's icon is
        // the identity cue).
        variant === "hero"
          ? // Soft, wide, low-opacity shadow (large blur, ~6% alpha) for a
            // premium subtle lift rather than a hard drop shadow. Matches the
            // layered-shadow convention used by artifact cards.
            "border-border bg-(--composer) p-1.5 shadow-[0_4px_16px_rgba(0,0,0,0.05),0_1px_2px_rgba(0,0,0,0.04)]"
          : // Docked: frosted glass over the scrolling transcript
            // (chat-wallpaper.css). A top highlight plus a soft, low shadow
            // keep the edge legible over any text passing beneath.
            "composer-glass border-border p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_1px_2px_rgba(0,0,0,0.04),0_10px_30px_-14px_rgba(0,0,0,0.18)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04),0_14px_32px_-18px_rgba(0,0,0,0.75)]",
        // Focus: the border steps toward the brand and a faint halo rings the
        // frame — calm enough to leave on while typing. Ring composes with
        // the elevation shadow instead of replacing it.
        !bashMode &&
          !isDragging &&
          "focus-within:border-[color-mix(in_oklab,var(--brand)_32%,var(--border))] focus-within:ring-[3px] focus-within:ring-[color-mix(in_oklab,var(--brand)_10%,transparent)]",
        // Inset (no offset band): an offset ring paints a background-coloured
        // gap that reads as a seam on the glass.
        isDragging && "ring-2 ring-inset ring-primary/60",
        // Bash mode: tint the frame so it's unmistakably "running a command",
        // not "messaging the agent".
        bashMode && "border-primary/60 ring-1 ring-primary/40",
      )}
    >
      {isDragging && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-primary/10 text-xs font-medium text-primary">
          {t("composer.dropFiles")}
        </div>
      )}

      {slashVisible && (
        <SlashMenu
          items={slashItems}
          activeIndex={slashIdx}
          onSelect={applySlash}
          onHover={setSlashActive}
          onCreateCommand={() => {
            setEditingCommand(null);
            setNewCommandSeed(slashQuery);
            setCommandDialogOpen(true);
            closeSlash();
          }}
          onEditCommand={(item) => {
            setEditingCommand({
              id: item.commandId!,
              name: item.name,
              description: item.description,
              prompt: item.prompt,
            });
            setCommandDialogOpen(true);
            closeSlash();
          }}
        />
      )}

      <SlashCommandDialog
        open={commandDialogOpen}
        onOpenChange={setCommandDialogOpen}
        command={editingCommand}
        initialName={newCommandSeed}
        onSaved={(command, created) => {
          if (created) {
            // Drop the user straight into the command they just wrote: the
            // token that opened the menu expands to the new prompt, same as
            // picking it. The token's own end (not the live caret, which the
            // dialog may have moved) bounds the replacement.
            const tokenEnd = Math.min(
              slashStart + 1 + slashQuery.length,
              text.length,
            );
            const insert = command.prompt;
            const next =
              text.slice(0, slashStart) + insert + text.slice(tokenEnd);
            const pos = slashStart + insert.length;
            updateText(next);
            requestAnimationFrame(() => {
              const node = taRef.current;
              if (!node) return;
              node.focus({ preventScroll: true });
              node.setSelectionRange(pos, pos);
            });
            return;
          }
          // An edit leaves the message alone and drops back into the menu,
          // which refetches on open and so shows the updated row.
          slashSuppress.current = false;
          setSlashOpen(true);
          requestAnimationFrame(() =>
            taRef.current?.focus({ preventScroll: true }),
          );
        }}
      />

      {mentionVisible && !slashVisible && (
        <MentionMenu
          tab={mentionTab}
          onTabChange={(k) => {
            setMentionTab(k);
            setMentionActive(0);
          }}
          items={mentionItems}
          activeIndex={mentionIdx}
          loading={filesWanted && mentionFilesLoading}
          onSelect={applyMention}
          onHover={setMentionActive}
        />
      )}

      {quote && !bashMode && (
        <div
          className={cn(
            // Flush with the card's top edge (cancel the container padding) so
            // the quote reads as its own section above the input, ChatGPT-style.
            "mb-1 flex items-center gap-2 rounded-t-[15px] border-b border-border/50 bg-muted/30 px-3 pb-2 pt-2.5",
            "-mx-1.5 -mt-1.5",
          )}
        >
          <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            &ldquo;{quote.replace(/\s+/g, " ")}&rdquo;
          </span>
          <button
            type="button"
            onClick={() => updateQuote("")}
            className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:text-foreground"
            aria-label={t("composer.removeQuote")}
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {attachments.length > 0 && (
        // One scrollable row (not wrapping) so adding files never grows the
        // dock by whole rows; top/right padding leaves room for the remove badges
        // (the overflow clip would otherwise shave the last one's ring).
        <div className="scrollbar-slim flex snap-x gap-2 overflow-x-auto pb-1.5 pl-1.5 pr-2 pt-2">
          {attachments.map((a, i) => (
            <div key={i} className="group/tile relative shrink-0 snap-start">
              {a.type === "image" ? (
                <button
                  type="button"
                  onClick={() => setPreviewImage(a)}
                  title={t("bubble.expandImage")}
                  className="fade-layer block cursor-zoom-in rounded-xl outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <img
                    src={a.previewUrl}
                    alt={a.name}
                    className="size-16 rounded-xl border border-border/70 object-cover shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                  />
                </button>
              ) : (
                <div
                  title={a.name}
                  className="flex h-16 max-w-48 items-center gap-2 rounded-xl border border-border/70 bg-foreground/[0.04] px-3"
                >
                  <FileIcon className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium">{a.name}</div>
                    <div className="text-2xs text-muted-foreground">
                      {formatBytes(a.sizeBytes)}
                    </div>
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => removeAttachment(i)}
                // Revealed on hover and for keyboard users (focus within the
                // tile); the ring cuts it out of the tile edge on any surface.
                className="fade-layer absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background opacity-0 outline-none ring-2 ring-(--composer) transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100 focus-visible:opacity-100 motion-reduce:transition-none"
                aria-label={t("composer.removeAttachment", { name: a.name })}
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <Dialog
        open={previewImage !== null}
        onOpenChange={(open) => !open && setPreviewImage(null)}
      >
        <DialogContent
          className="grid max-h-[90vh] max-w-[90vw] place-items-center border-none bg-transparent p-0 ring-0 sm:max-w-[90vw]"
          showCloseButton={false}
        >
          <DialogTitle className="sr-only">
            {previewImage?.name ?? t("bubble.attachment")}
          </DialogTitle>
          {previewImage && (
            <img
              src={previewImage.previewUrl}
              alt={previewImage.name}
              className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain shadow-xl"
            />
          )}
        </DialogContent>
      </Dialog>

      {bashMode && (
        <div className="flex items-center gap-1.5 px-2.5 pt-1.5 text-xs font-medium text-primary">
          <Terminal className="size-3" />
          <span>{t("composer.bashHint")}</span>
        </div>
      )}

      <div className="relative">
        <MentionHighlight
          ref={highlightRef}
          text={text}
          labels={mentionLabels}
          // Mirror the textarea's type exactly — the pills only line up if
          // both layers wrap alike.
          className={cn(
            "min-h-14 text-chat leading-normal",
            variant === "hero" ? "px-2.5 py-2.5" : "px-2.5 py-2",
          )}
        />
        <Textarea
          ref={taRef}
          value={text}
          onScroll={(e) => {
            const layer = highlightRef.current;
            if (layer) layer.scrollTop = e.currentTarget.scrollTop;
          }}
          onChange={(e) => {
            slashSuppress.current = false; // a fresh edit re-arms the menu
            mentionSuppress.current = false;
            updateText(e.target.value);
            syncSlash();
            syncMention();
          }}
          onClick={() => {
            syncSlash();
            syncMention();
          }}
          onKeyUp={(e) => {
            // Re-detect on caret moves (arrows/home/end/click); typing is already
            // covered by onChange. Skip keys the slash/mention-nav handler consumes.
            if (
              ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)
            )
              return;
            syncSlash();
            syncMention();
          }}
          onPaste={(e) => {
            const files: File[] = [];
            for (const item of Array.from(e.clipboardData?.items ?? [])) {
              if (item.kind === "file") {
                const f = item.getAsFile();
                if (f) files.push(f);
              }
            }
            const pastedText = e.clipboardData?.getData("text/plain") ?? "";
            const textAsFile =
              pastedText.length > LONG_PASTE_CHARS
                ? new File([pastedText], "pasted.txt", { type: "text/plain" })
                : null;
            // No files and reasonably-sized text → let the browser paste normally.
            if (!files.length && !textAsFile) return;
            // Mixed paste (image + text): hijack the event so the images become
            // attachments, but don't drop the accompanying text — insert it at
            // the caret ourselves since preventDefault cancels the native paste.
            e.preventDefault();
            if (textAsFile) files.push(textAsFile);
            // A Finder file copy carries the real path on the pasteboard; resolve
            // it first so addFiles can reference a too-large file by path instead
            // of skipping it. Best-effort — falls back to the byte path on any
            // failure or off macOS.
            api
              .readClipboardFilePaths()
              .then((paths) => {
                const hints = new Map<string, string>();
                for (const p of paths) {
                  const base = p.split("/").pop();
                  if (base) hints.set(base, p);
                }
                return addFiles(files, hints);
              })
              .catch(() => addFiles(files));
            if (pastedText && !textAsFile) insertTextAtCaret(pastedText);
          }}
          onKeyDown={(e) => {
            const composing = e.nativeEvent.isComposing || e.keyCode === 229;
            // Backspace right after a mention pill removes the whole token (plus
            // the space that follows it) instead of nibbling the label.
            if (e.key === "Backspace" && !composing && mentionRefs.length > 0) {
              const el = e.currentTarget;
              const caret = el.selectionStart ?? 0;
              if (caret > 0 && caret === el.selectionEnd) {
                const head = text.slice(0, caret);
                const tokens = mentionRefs
                  .map((r) => mentionToken(r.label))
                  .sort((a, b) => b.length - a.length);
                for (const token of tokens) {
                  const trailing = head.endsWith(`${token} `)
                    ? 1
                    : head.endsWith(token)
                      ? 0
                      : -1;
                  if (trailing < 0) continue;
                  const start = head.length - token.length - trailing;
                  const before = start > 0 ? text[start - 1] : "";
                  if (before && !/\s/.test(before)) continue;
                  e.preventDefault();
                  const next = text.slice(0, start) + text.slice(caret);
                  updateText(next);
                  requestAnimationFrame(() => {
                    const node = taRef.current;
                    if (!node) return;
                    node.setSelectionRange(start, start);
                    syncMention();
                  });
                  return;
                }
              }
            }
            // Slash menu owns the navigation keys while it's open. Guard against
            // IME composition so candidate selection isn't stolen.
            if (slashVisible && !composing) {
              // Clamp at the ends instead of wrapping, like the @-mention menu.
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setSlashActive(Math.min(slashIdx + 1, slashItems.length - 1));
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setSlashActive(Math.max(slashIdx - 1, 0));
                return;
              }
              if (e.key === "Enter" || e.key === "Tab") {
                e.preventDefault();
                applySlash(slashItems[slashIdx]);
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                slashSuppress.current = true;
                closeSlash();
                return;
              }
            }
            // The @-mention menu owns the same nav keys when it's open (and the
            // slash menu isn't — they're mutually exclusive per caret token).
            if (mentionVisible && !slashVisible && !composing) {
              const n = Math.max(1, mentionItems.length);
              // Clamp at the ends instead of wrapping — pressing ↑ on the first
              // row (or ↓ on the last) is a no-op.
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setMentionActive((i) => Math.min(i + 1, n - 1));
                return;
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setMentionActive((i) => Math.max(i - 1, 0));
                return;
              }
              // Tab / ⇧Tab walk the kind tabs (All → Functions → … → Chats);
              // ⏎ picks the highlighted row.
              if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                setMentionTab((k) => nextMentionTab(k, e.shiftKey ? -1 : 1));
                setMentionActive(0);
                return;
              }
              if (e.key === "Enter") {
                // Nothing to pick (e.g. an email-like `@word`): close the menu and
                // let Enter fall through to send as usual.
                if (mentionItems.length === 0) {
                  mentionSuppress.current = true;
                  closeMention();
                } else {
                  e.preventDefault();
                  applyMention(mentionItems[mentionIdx]);
                  return;
                }
              }
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                mentionSuppress.current = true;
                closeMention();
                return;
              }
            }
            // Recall previously sent prompts with ↑ / ↓ when neither popup menu
            // owns those keys and the caret is at the first/last line.
            if (
              (e.key === "ArrowUp" || e.key === "ArrowDown") &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              !composing
            ) {
              const el = e.currentTarget;
              const caret = stepHistory(
                e.key === "ArrowUp" ? "up" : "down",
                el.selectionStart ?? 0,
                el.selectionEnd ?? 0,
              );
              if (caret !== null) {
                e.preventDefault();
                slashSuppress.current = true;
                mentionSuppress.current = true;
                closeSlash();
                closeMention();
                requestAnimationFrame(() => {
                  taRef.current?.setSelectionRange(caret, caret);
                });
                return;
              }
            }
            // Tab takes the grey suggested prompt, like Claude Code's TUI.
            // It wins over the runtime cycle below only while one is shown.
            if (
              suggestion &&
              e.key === "Tab" &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              !composing
            ) {
              e.preventDefault();
              updateText(suggestion);
              requestAnimationFrame(() => {
                const node = taRef.current;
                node?.setSelectionRange(suggestion.length, suggestion.length);
              });
              return;
            }
            // Tab cycles the runtime rows — runtimes and presets in the picker
            // order — matching the quick launcher and the task dialog. The slash
            // menu above already consumed Tab when open, so here it's free to
            // repurpose. Only a bare Tab, though — Ctrl/Cmd+Tab must fall through
            // to the window handler (Ctrl+Tab = switch to previous view) instead
            // of being swallowed here.
            if (
              e.key === "Tab" &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.altKey &&
              !composing &&
              onRequestBackendSwitch
            ) {
              e.preventDefault();
              onRequestBackendSwitch(
                nextRuntimeTarget(runtimeEntries, enabledBackendIds, {
                  backend,
                  model: conversationId ? cliTuning.model : pendingCliModel,
                  effort: conversationId ? cliTuning.effort : pendingCliEffort,
                }),
              );
              return;
            }
            // Don't intercept Enter while an IME is composing — Chinese / Japanese
            // / Korean users press Enter to commit candidates, and a naive check
            // would steal that keystroke and send a half-typed prompt.
            // `nativeEvent.isComposing` is the spec; `keyCode === 229` is the
            // legacy fallback for browsers that drop isComposing during commit.
            if (e.key === "Enter" && !e.shiftKey) {
              if (composing) return;
              e.preventDefault();
              submit();
            }
          }}
          placeholder={
            suggestion
              ? suggestion
              : bashMode
              ? t("composer.bashPlaceholder")
              : withFocusHint(
                  placeholder ??
                    (streaming
                      ? onQueue
                        ? t("composer.placeholderQueue")
                        : t("composer.placeholderRunning")
                      : variant === "hero"
                        ? heroPlaceholder
                        : t("composer.placeholderDocked")),
                )
          }
          rows={1}
          // Spell/grammar checking and autocorrect re-check the whole draft on
          // every keystroke through a sync IPC to the UI process, which stalls
          // both processes while IMEs like Doubao are waiting on text queries.
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          disabled={disabled}
          className={cn(
            "relative min-h-14 resize-none border-0 bg-transparent shadow-none placeholder:text-muted-foreground/70 focus-visible:ring-0 dark:bg-transparent",
            // md:text-chat overrides the shared Textarea's md:text-sm, so the
            // draft is set at the "Message font size" like the messages.
            "text-chat md:text-chat",
            // Pinned to the default leading regardless of the "Line height"
            // setting: WebKit draws a textarea caret from the previous line's
            // bottom, so extra leading makes it overshoot the text on every
            // line after the first.
            "leading-normal",
            variant === "hero" ? "px-2.5 py-2.5" : "px-2.5 py-2",
            suggestion && "pr-14",
          )}
        />
        {suggestion && (
          <Kbd
            aria-hidden
            className={cn(
              "pointer-events-none absolute right-2.5",
              variant === "hero" ? "top-3" : "top-2.5",
            )}
          >
            Tab
          </Kbd>
        )}
      </div>
      {attachError && (
        <div className="px-2 pb-1 text-xs text-destructive">{attachError}</div>
      )}
      <div className="flex min-h-8 items-center justify-between gap-2 pb-0.5 pl-1 pr-0.5 pt-0.5">
        {/* min-w-0 lets the picker cluster shrink (each trigger truncates) so
            the send button never overflows the frame in a narrow chat pane.
            Tight gaps: the hover pills nearly touch, like one control rail. */}
        <div className="flex min-w-0 items-center gap-0.5">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled}
            title={t("composer.attachFile")}
            aria-label={t("composer.attachFile")}
            className={cn(composerControlClass, "w-7 justify-center px-0")}
          >
            <Paperclip className="size-3.5" />
          </button>
          <WorkspacePicker
            workspaceDir={workspaceDir}
            defaultWorkspace={defaultWorkspace}
            onChange={onWorkspaceChange}
            disabled={disabled}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              taRef.current?.focus({ preventScroll: true });
            }}
            context={
              <GitBranchIndicator
                conversationId={conversationId ?? null}
                workspaceDir={workspaceDir}
                defaultWorkspace={defaultWorkspace}
                streaming={!!streaming}
              />
            }
          />
          {/* Runtime on the left, its model/effort tuning on the right — the
              BackendPicker renders the CLI tuning menu itself; the pi model
              picker follows for the built-in runtime. */}
          <BackendPicker
            conversationId={conversationId ?? null}
            disabled={disabled}
            pendingValue={pendingBackend}
            pendingModel={pendingCliModel}
            pendingEffort={pendingCliEffort}
            onPendingTuningChange={onPendingTuningChange}
            backendSwitch={backendSwitch}
            tuningMenuOpen={cliTuningOpen}
            onTuningMenuOpenChange={setCliTuningOpen}
            onTuningChange={onRuntimeTuningChange}
            onBackendChange={(b) => {
              setBackend(b);
              setRuntimeReady(true);
              if (!conversationId) onPendingBackendChange?.(b);
            }}
          />
          {backend === "pi" && (
            <ModelPicker
              value={modelChoice}
              onChange={onModelChange}
              disabled={disabled}
            />
          )}
          {ambientAvailable && (
            <button
              type="button"
              onClick={toggleAmbient}
              disabled={disabled}
              title={t(
                ambientOn ? "composer.ambientOn" : "composer.ambientOff",
              )}
              aria-pressed={ambientOn}
              className={cn(
                composerControlClass,
                "w-7 justify-center px-0 aria-pressed:bg-primary/10",
              )}
            >
              <Radar
                className={cn("size-3.5", ambientOn && "text-primary")}
              />
            </button>
          )}
        </div>
        {bashMode ? (
          // Terminal commands are independent of the agent stream, so always
          // offer a Run button here (never the abort affordance).
          <Button
            type="button"
            size="icon-sm"
            className={cn(PRIMARY_DISC, SEND_DISC)}
            onClick={submit}
            disabled={disabled || !bashCommand}
            title={t("composer.runBash")}
            aria-label={t("composer.runBash")}
          >
            <Terminal className="size-3.5" />
          </Button>
        ) : streaming ? (
          // Stop: a calm filled disc with a solid square glyph rather than an
          // alarm-red button — stopping a run is routine, not destructive.
          <Button
            type="button"
            size="icon-sm"
            className={cn(
              PRIMARY_DISC,
              "bg-foreground text-background hover:bg-foreground/85 shadow-[inset_0_-3px_0_color-mix(in_oklab,var(--background)_22%,transparent)] active:not-aria-[haspopup]:shadow-[inset_0_-1px_0_color-mix(in_oklab,var(--background)_22%,transparent)]",
            )}
            onClick={onAbort}
            title={t("composer.abort")}
            aria-label={t("composer.abort")}
          >
            <Square className="size-3 fill-current" />
          </Button>
        ) : (
          <Button
            type="button"
            size="icon-sm"
            className={cn(PRIMARY_DISC, SEND_DISC)}
            onClick={submit}
            disabled={
              disabled || (!text.trim() && !quote && attachments.length === 0)
            }
            title={t("composer.send")}
            aria-label={t("composer.send")}
          >
            <ArrowUp className="size-4" />
          </Button>
        )}
      </div>
    </div>
  );
}
