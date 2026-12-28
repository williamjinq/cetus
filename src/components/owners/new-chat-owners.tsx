"use client";
// The owners at work, one quiet line each under a new chat's composer: what
// each is for, where its number stands, and whether it is waiting on the user.
import { ChevronRight } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { useOwnersBootstrap, useOwnersStore } from "@/lib/owners-store";
import type { Owner } from "@/lib/types";
import { fmt } from "./metric-format";
import { ownerDisplayState, StatusDot } from "./owner-status";
import { useOwnerRsi } from "./use-owner-rsi";

const SHOWN = 3;

export function NewChatOwners({ onOpen }: { onOpen: (ownerId: string) => void }) {
  useOwnersBootstrap();
  const owners = useOwnersStore((s) => s.owners);
  const shown = owners
    .filter((o) => o.status !== "paused" || o.openInbox > 0)
    .sort(
      (a, b) =>
        Number(b.openInbox > 0) - Number(a.openInbox > 0) ||
        (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0),
    )
    .slice(0, SHOWN);
  if (shown.length === 0) return null;
  return (
    <ul className="grid gap-px px-1.5">
      {shown.map((o) => (
        <Row key={o.id} owner={o} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function Row({ owner, onOpen }: { owner: Owner; onOpen: (id: string) => void }) {
  const { t } = useTranslation("owners");
  const rsi = useOwnerRsi(owner.id, `${owner.updatedAt}:${owner.lastReport?.at ?? 0}`);
  const last = rsi?.series.at(-1);
  const state = ownerDisplayState(owner, 0);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(owner.id)}
        className="group flex h-[30px] w-full items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground transition-colors duration-(--motion-fast) hover:bg-accent hover:text-foreground motion-reduce:transition-none"
      >
        <span className="min-w-0 truncate text-foreground/85">{owner.name}</span>
        {last && (
          <span className="min-w-0 shrink-[2] truncate text-xs tabular-nums">
            {fmt(last.value)} {last.name}
          </span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs">
          <StatusDot state={state} />
          {owner.openInbox > 0
            ? t("row.waiting", { count: owner.openInbox })
            : t(`state.${state}`)}
        </span>
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 opacity-50 group-hover:opacity-100"
        />
      </button>
    </li>
  );
}
