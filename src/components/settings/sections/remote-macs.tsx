"use client";

// Settings → Remote → "Other Macs": pair this Mac as a client of another
// Mac's Cetus and manage those links. The other Mac's chats then show up in
// this sidebar under its name (see lib/remote-hosts).
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Laptop, Link2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  remoteHosts,
  startRemoteHosts,
  useRemoteHosts,
  type RemoteHost,
} from "@/lib/remote-hosts";
import { SettingsGroup, SettingsSubheading } from "../settings-controls";

export function OtherMacs() {
  const { t } = useTranslation("settings");
  const hosts = useRemoteHosts((s) => s.hosts);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    startRemoteHosts();
    remoteHosts
      .list()
      .then((hosts) => useRemoteHosts.setState({ hosts }))
      .catch(() => {});
  }, []);

  async function pair() {
    const value = link.trim();
    if (!value) return;
    setBusy(true);
    try {
      const host = await remoteHosts.pair(value);
      setLink("");
      toast.success(t("remote.macs.paired", { name: host.name }));
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(host: RemoteHost) {
    setBusy(true);
    try {
      const hosts = await remoteHosts.remove(host.id);
      useRemoteHosts.setState({ hosts });
    } catch (e) {
      toast.error(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-8">
      <SettingsSubheading
        title={t("remote.macs.title")}
        description={t("remote.macs.description")}
      />
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void pair();
        }}
      >
        <Input
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="cetus://pair#…"
          spellCheck={false}
          autoComplete="off"
          className="h-8 font-mono text-xs"
          disabled={busy}
        />
        <Button type="submit" size="sm" className="gap-1.5" disabled={busy || !link.trim()}>
          <Link2 className="size-3.5" />
          {t("remote.macs.pair")}
        </Button>
      </form>
      {hosts.length > 0 && (
        <SettingsGroup className="mt-3">
          {hosts.map((h) => (
            <HostRow key={h.id} host={h} busy={busy} onRemove={() => void remove(h)} />
          ))}
        </SettingsGroup>
      )}
    </div>
  );
}

function HostRow({
  host,
  busy,
  onRemove,
}: {
  host: RemoteHost;
  busy: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation("settings");
  const online = host.status === "online";
  const via = host.via ? t(`remote.macs.via.${host.via}`) : "";
  const detail = online
    ? host.latencyMs != null
      ? t("remote.macs.onlineVia", { via, ms: host.latencyMs })
      : via
    : host.status === "connecting"
      ? t("remote.macs.connecting")
      : (host.error ?? t("remote.macs.offline"));
  return (
    <div className="flex min-h-11 items-center gap-3 py-1.5 pr-2 pl-4">
      <Laptop className="size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5 truncate text-sm">
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              online
                ? "bg-emerald-500"
                : host.status === "connecting"
                  ? "bg-amber-400"
                  : "bg-muted-foreground/50",
            )}
          />
          {host.name}
        </div>
        <div
          className={cn(
            "truncate text-xs",
            online ? "text-emerald-600 dark:text-emerald-500" : "text-muted-foreground",
          )}
          title={detail}
        >
          {detail}
        </div>
      </div>
      {!online && (
        <Button
          size="sm"
          variant="ghost"
          className="gap-1.5 text-muted-foreground"
          onClick={() => void remoteHosts.reconnect(host.id)}
        >
          <RefreshCw className="size-3.5" />
          {t("remote.macs.retry")}
        </Button>
      )}
      <Button
        size="sm"
        variant="ghost"
        className="text-muted-foreground hover:text-destructive"
        disabled={busy}
        onClick={onRemove}
      >
        {t("remote.macs.remove")}
      </Button>
    </div>
  );
}
