"use client";
// The new chat page: a headline over the composer. A switch turns the draft
// from a message into an owner's goal (RSI), and the owners already at work
// are listed underneath.
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { NewChatOwners } from "@/components/owners/new-chat-owners";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import { RsiIcon } from "@/components/owners/rsi-icon";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import { ownerNameFromGoal } from "@/lib/owner-method";
import {
  Composer,
  type ComposerAttachment,
  type ComposerDraftRequest,
  type ComposerRuntimeSelection,
} from "./composer";
import { GlyphBackdrop } from "./glyph-backdrop";

type Props = Omit<
  ComponentProps<typeof Composer>,
  "variant" | "goal" | "placeholder" | "draftRequest"
> & {
  headline: string;
  /** Nudge the column toward the sidebar (see ChatPane's prop). */
  opticalCenter: boolean;
  onOwnerStarted: (ownerId: string, conversationId: string | null) => void;
  onOpenOwner: (ownerId: string) => void;
};

export function NewChatHero({
  headline,
  opticalCenter,
  onOwnerStarted,
  onOpenOwner,
  ...composer
}: Props) {
  const { t } = useTranslation("chat");
  const { focusToken, workspaceDir, defaultWorkspace } = composer;
  const [mode, setMode] = useState<"chat" | "rsi">("chat");
  // Every new chat starts as a chat.
  useEffect(() => setMode("chat"), [focusToken]);
  const rsi = mode === "rsi";
  const [starting, setStarting] = useState(false);
  const [restored, setRestored] = useState<ComposerDraftRequest | null>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  const shift = opticalCenter ? "xl:-translate-x-10 2xl:-translate-x-12" : "";

  async function startOwner(
    goal: string,
    _attachments: ComposerAttachment[],
    runtime?: ComposerRuntimeSelection,
  ) {
    const backend = runtime?.backend ?? composer.pendingBackend ?? "pi";
    setStarting(true);
    try {
      const { owner, conversation } = await api.createOwner({
        name: ownerNameFromGoal(goal),
        goal,
        // A folder picked for this chat is where the owner works. The default
        // one is just where chats live.
        workspaces:
          workspaceDir?.startsWith("/") && workspaceDir !== defaultWorkspace
            ? [{ dir: workspaceDir, role: "" }]
            : [],
        autonomy: "auto",
        maxRunsPerDay: 6,
        model: composer.modelChoice,
        backend,
        cliModel: backend === "pi" ? "" : (runtime?.cliModel ?? ""),
        cliEffort: backend === "pi" ? "" : (runtime?.cliEffort ?? ""),
      });
      onOwnerStarted(owner.id, conversation?.id ?? null);
    } catch (e) {
      toast.error(String(e));
      // The composer clears as it sends; hand the goal back.
      setRestored((d) => ({ id: (d?.id ?? 0) + 1, text: goal, attachments: [] }));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center overflow-hidden px-6">
      {/* Remounts per new chat, so the light rises again. */}
      <GlyphBackdrop key={focusToken} rsi={rsi} className={shift} />
      <div
        ref={columnRef}
        className={`relative z-10 w-full max-w-2xl space-y-4 panel-motion transition-[translate] ${shift}`}
      >
        {/* Hangs above the column, so the headline keeps its place. */}
        <div className="absolute inset-x-0 bottom-full flex justify-center pb-5">
          <SegmentedControl
            value={mode}
            onValueChange={(next) => {
              setMode(next);
              requestAnimationFrame(() =>
                columnRef.current?.querySelector("textarea")?.focus({ preventScroll: true }),
              );
            }}
            aria-label={t("rsi.switch")}
          >
            <SegmentedControlItem value="chat">
              <MessageSquare />
              {t("rsi.chat")}
            </SegmentedControlItem>
            <SegmentedControlItem value="rsi">
              <RsiIcon />
              {t("rsi.rsi")}
            </SegmentedControlItem>
          </SegmentedControl>
        </div>
        <h1 className="text-center font-serif text-4xl italic tracking-tight text-foreground">
          {rsi ? t("rsi.headline") : headline}
        </h1>
        <Composer
          {...composer}
          variant="hero"
          goal={rsi}
          placeholder={rsi ? t("rsi.placeholder") : undefined}
          draftRequest={restored}
          disabled={composer.disabled || starting}
          onSend={rsi ? startOwner : composer.onSend}
          onBash={rsi ? undefined : composer.onBash}
        />
        {/* Hangs below the column, so it never moves the composer. */}
        <div className="absolute inset-x-0 top-full pt-3">
          {rsi ? (
            <p className="text-center text-xs leading-relaxed text-muted-foreground">
              {t("rsi.explain")}
            </p>
          ) : (
            <NewChatOwners onOpen={onOpenOwner} />
          )}
        </div>
      </div>
    </div>
  );
}
