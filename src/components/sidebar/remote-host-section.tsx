"use client";

import type { ReactNode } from "react";
import { ChevronRight, Laptop, RefreshCw } from "lucide-react";
import { SidebarGroupLabel } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { remoteHosts, type RemoteHost } from "@/lib/remote-hosts";

/** Collapse key for a host's whole section (shares the folder collapse set). */
export function hostCollapseKey(hostId: string): string {
  return `rh:${hostId}:`;
}

/** Header of one paired Mac's block in the chat list: its name, a status dot
 *  and how we're reaching it; its folders render below as `children`. */
export function RemoteHostSection({
  host,
  collapsed,
  onToggleCollapse,
  children,
}: {
  host: RemoteHost;
  collapsed: boolean;
  onToggleCollapse: (key: string) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation("sidebar");
  const key = hostCollapseKey(host.id);
  const online = host.status === "online";
  const status =
    host.status === "online"
      ? t(`remote.via.${host.via ?? "relay"}`)
      : host.status === "connecting"
        ? t("remote.status.connecting")
        : host.status === "unpaired"
          ? t("remote.status.unpaired")
          : t("remote.status.offline");
  return (
    <div className="mt-2">
      <div className="group/project-row relative px-2">
        <SidebarGroupLabel
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          onClick={() => onToggleCollapse(key)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggleCollapse(key);
            }
          }}
          className="cursor-pointer select-none pr-16 text-[11px] font-semibold uppercase tracking-wide"
        >
          <Laptop className="mr-1.5 !size-3.5 shrink-0" />
          <span className="truncate normal-case">{host.name}</span>
          <ChevronRight
            className={cn(
              "ml-1 !size-3 shrink-0 opacity-60 transition-transform duration-150 ease-out motion-reduce:transition-none",
              !collapsed && "rotate-90",
            )}
          />
        </SidebarGroupLabel>
        <div className="absolute right-4 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <span
                  className={cn(
                    "size-1.5 rounded-full",
                    online
                      ? "bg-emerald-500"
                      : host.status === "connecting"
                        ? "bg-amber-400"
                        : "bg-muted-foreground/50",
                  )}
                />
                {status}
              </span>
            </TooltipTrigger>
            <TooltipContent side="right" className="max-w-64">
              {online
                ? host.latencyMs != null
                  ? t("remote.tooltip.latency", { ms: host.latencyMs })
                  : status
                : (host.error ?? status)}
            </TooltipContent>
          </Tooltip>
          {!online && (
            <button
              type="button"
              onClick={() => void remoteHosts.reconnect(host.id)}
              className="flex size-4 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="size-3" />
              <span className="sr-only">{t("remote.reconnect")}</span>
            </button>
          )}
        </div>
      </div>
      {!collapsed && children}
    </div>
  );
}
