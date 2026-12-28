"use client";

import { useRef } from "react";
import { Check, ChevronsUpDown, Laptop, RefreshCw } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { useTranslation } from "@/lib/i18n";
import { remoteHosts, useRemoteHosts, type RemoteHost } from "@/lib/remote-hosts";

/** Only while it is still connecting; otherwise the words are enough. */
function ConnectingDot({ host }: { host: RemoteHost }) {
  if (host.status !== "connecting") return null;
  return <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-amber-400" />;
}

/** Which Mac the sidebar shows, like the phone's picker. Only drawn once
 *  another Mac is paired. */
export function MachineSelect({
  onChange,
}: {
  onChange: (hostId: string | null) => void;
}) {
  const { t } = useTranslation("sidebar");
  const hosts = useRemoteHosts((s) => s.hosts);
  const machine = useRemoteHosts((s) => s.machine);
  // Focus returns here only after a keyboard pick; after a click it would leave
  // a ring on the row (see ModeSelect).
  const openedByPointer = useRef(false);
  if (hosts.length === 0) return null;
  const current = hosts.find((h) => h.id === machine) ?? null;
  const statusOf = (h: RemoteHost) =>
    h.status === "online"
      ? t(`remote.via.${h.via ?? "relay"}`)
      : t(`remote.status.${h.status}`);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          data-testid="machine-select"
          title={current?.error ?? undefined}
          onPointerDown={() => {
            openedByPointer.current = true;
          }}
          onKeyDown={() => {
            openedByPointer.current = false;
          }}
        >
          <Laptop />
          <span className="min-w-0 flex-1 truncate">
            {current ? current.name : t("machine.this")}
          </span>
          {current && current.status !== "online" && (
            <span className="flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground">
              <ConnectingDot host={current} />
              {statusOf(current)}
            </span>
          )}
          <ChevronsUpDown className="text-muted-foreground" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        side="top"
        size="sm"
        className="min-w-56 rounded-lg"
        onCloseAutoFocus={(e) => {
          if (openedByPointer.current) e.preventDefault();
        }}
      >
        <DropdownMenuItem onSelect={() => onChange(null)} className="gap-2">
          <Laptop className="size-3.5 text-muted-foreground" />
          <span className="flex-1">{t("machine.this")}</span>
          {!current && <Check className="size-3.5" />}
        </DropdownMenuItem>
        {hosts.map((h) => (
          <DropdownMenuItem key={h.id} onSelect={() => onChange(h.id)} className="gap-2">
            <Laptop className="size-3.5 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{h.name}</span>
            <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
              <ConnectingDot host={h} />
              {statusOf(h)}
            </span>
            {current?.id === h.id && <Check className="size-3.5" />}
          </DropdownMenuItem>
        ))}
        {current && current.status !== "online" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => void remoteHosts.reconnect(current.id)}
              className="gap-2"
            >
              <RefreshCw className="size-3.5 text-muted-foreground" />
              {t("remote.reconnect")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
