"use client";
import { useMemo, useState } from "react";
import {
  Clock,
  Folder,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { describeSchedule, formatLastRun, formatNextRun } from "@/lib/automation";
import { useTranslation } from "@/lib/i18n";
import { workspaceName } from "@/lib/paths";
import { BACKENDS } from "@/components/chat/backend-picker";
import type { Automation } from "@/lib/types";
import { EmptyState } from "@/components/workspace/empty-state";

interface Props {
  automations: Automation[];
  defaultWorkspace: string;
  onNew: () => void;
  onEdit: (a: Automation) => void;
  onToggle: (a: Automation, enabled: boolean) => void;
  onRunNow: (a: Automation) => void;
  onDelete: (a: Automation) => void;
  onOpenConversation: (id: string) => void;
}

type AutomationSort = "updatedAt" | "createdAt";

const AUTOMATION_SORT_STORAGE_KEY = "cetus:automationSort";

function loadAutomationSort(): AutomationSort {
  if (typeof window === "undefined") return "updatedAt";
  try {
    const saved = window.localStorage.getItem(AUTOMATION_SORT_STORAGE_KEY);
    return saved === "createdAt" ? "createdAt" : "updatedAt";
  } catch {
    return "updatedAt";
  }
}

function saveAutomationSort(value: AutomationSort) {
  try {
    window.localStorage.setItem(AUTOMATION_SORT_STORAGE_KEY, value);
  } catch {}
}

export function AutomationsView({
  automations,
  defaultWorkspace,
  onNew,
  onEdit,
  onToggle,
  onRunNow,
  onDelete,
  onOpenConversation,
}: Props) {
  const { t } = useTranslation("automation");
  const [sortBy, setSortBy] = useState<AutomationSort>(loadAutomationSort);
  const sortedAutomations = useMemo(
    () =>
      [...automations].sort(
        (a, b) => b[sortBy] - a[sortBy] || a.name.localeCompare(b.name),
      ),
    [automations, sortBy],
  );
  return (
    <div className="scrollbar-slim flex-1 overflow-y-auto px-6 pb-8 pt-2">
      <div className="mx-auto w-full max-w-5xl">
        <header className="flex items-end justify-between gap-4 pb-5">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              {t("view.title")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("view.subtitle")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {automations.length > 0 && (
              <Select
                value={sortBy}
                onValueChange={(value) => {
                  const next = value as AutomationSort;
                  setSortBy(next);
                  saveAutomationSort(next);
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-40"
                  aria-label={t("view.sortLabel")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="updatedAt">{t("view.sortUpdated")}</SelectItem>
                  <SelectItem value="createdAt">{t("view.sortCreated")}</SelectItem>
                </SelectContent>
              </Select>
            )}
            <Button size="sm" onClick={onNew}>
              <Plus />
              {t("view.new")}
            </Button>
          </div>
        </header>

        {automations.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Clock />}
              title={t("empty.title")}
              description={t("empty.description")}
              className="py-12"
            >
              <Button size="sm" variant="outline" onClick={onNew}>
                <Plus />
                {t("view.new")}
              </Button>
            </EmptyState>
          </Card>
        ) : (
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            {sortedAutomations.map((a) => (
              <AutomationCard
                key={a.id}
                automation={a}
                defaultWorkspace={defaultWorkspace}
                onEdit={() => onEdit(a)}
                onToggle={(enabled) => onToggle(a, enabled)}
                onRunNow={() => onRunNow(a)}
                onDelete={() => onDelete(a)}
                onOpenConversation={onOpenConversation}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AutomationCard({
  automation,
  defaultWorkspace,
  onEdit,
  onToggle,
  onRunNow,
  onDelete,
  onOpenConversation,
}: {
  automation: Automation;
  defaultWorkspace: string;
  onEdit: () => void;
  onToggle: (enabled: boolean) => void;
  onRunNow: () => void;
  onDelete: () => void;
  onOpenConversation: (id: string) => void;
}) {
  const { t } = useTranslation("automation");
  const a = automation;
  const backend = BACKENDS.find((b) => b.id === a.backend);
  return (
    <Card className={cn("min-w-0", !a.enabled && "opacity-70")}>
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <Clock className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{a.name || t("card.untitled")}</span>
        </CardTitle>
        <CardDescription className="line-clamp-2 min-w-0 break-words leading-snug">
          {a.prompt}
        </CardDescription>
        <CardAction className="gap-0.5">
          <Switch
            checked={a.enabled}
            onCheckedChange={onToggle}
            aria-label={a.enabled ? t("card.disable") : t("card.enable")}
            className="mr-1"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onRunNow}
            title={t("card.runNow")}
            aria-label={t("card.runNow")}
            className="text-muted-foreground"
          >
            <Play />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={t("card.more")}
              >
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-36 rounded-lg">
              <DropdownMenuItem onClick={onEdit}>
                <Pencil />
                <span>{t("card.edit")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onRunNow}>
                <Play />
                <span>{t("card.runNow")}</span>
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={onDelete}>
                <Trash2 />
                <span>{t("card.delete")}</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>

      <CardContent className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
        <Badge className="max-w-full min-w-0 text-foreground/80">
          <span className="truncate">{describeSchedule(a.schedule)}</span>
        </Badge>
        {a.backend && a.backend !== "pi" && (
          <Badge className="max-w-full min-w-0 text-foreground/80">
            {backend && <backend.icon className="size-3 rounded-[2px]" />}
            <span className="truncate">{backend?.label ?? a.backend}</span>
          </Badge>
        )}
        {a.enabled ? (
          <span>{t("card.next", { time: formatNextRun(a.nextRunAt) })}</span>
        ) : (
          <Badge variant="warning">{t("card.paused")}</Badge>
        )}
        <span className="inline-flex min-w-0 items-center gap-1">
          {!a.workspaceDir || a.workspaceDir === defaultWorkspace ? (
            <MessageSquare className="size-3 shrink-0" />
          ) : (
            <Folder className="size-3 shrink-0" />
          )}
          <span className="truncate">
            {shorten(a.workspaceDir, defaultWorkspace, t("card.defaultWorkspace"))}
          </span>
        </span>
      </CardContent>

      <CardFooter className="min-w-0 border-t border-border/70 text-xs">
        <span className="truncate text-muted-foreground">
          {a.runCount > 0
            ? t(a.runCount === 1 ? "card.runs" : "card.runs_plural", {
                count: a.runCount,
                time: formatLastRun(a.lastRunAt),
              })
            : t("card.neverRun")}
        </span>
        {a.lastStatus === "error" && (
          <Badge variant="destructive" title={a.lastError ?? undefined}>
            {t("card.lastRunFailed")}
          </Badge>
        )}
        {a.lastConversationId && (
          <Button
            type="button"
            variant="link"
            onClick={() => onOpenConversation(a.lastConversationId!)}
            className="ml-auto h-auto shrink-0 p-0 text-xs"
          >
            {t("card.viewLastRun")}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}

function shorten(
  p: string,
  defaultWorkspace: string,
  defaultLabel: string,
): string {
  if (!p || p === defaultWorkspace) return defaultLabel;
  return workspaceName(p);
}
