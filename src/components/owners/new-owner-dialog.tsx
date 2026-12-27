"use client";
// Hiring an owner: only what's needed to start — a name, the goal, where it
// works, and how much it may do alone. Everything else (metric, cadence,
// access) is worked out in the onboarding chat that opens right after.

import { useEffect, useMemo, useState } from "react";
import { Folder, FolderPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRuntimeCatalog } from "@/components/chat/backend-picker";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import { loadRecentWorkspaces } from "@/lib/recent-workspaces";
import {
  DEFAULT_MODEL_CHOICE,
  type BackendId,
  type ModelChoice,
  type Owner,
  type OwnerAutonomy,
  type OwnerWorkspace,
} from "@/lib/types";
import { AutonomyPicker, RuntimeField } from "./owner-fields";
import { shortPath } from "./owner-status";

export function NewOwnerDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (owner: Owner, onboardingConversationId: string | null) => void;
}) {
  const { t } = useTranslation("owners");
  const { defaultBackend } = useRuntimeCatalog();
  const [name, setName] = useState("");
  const [goal, setGoal] = useState("");
  const [repos, setRepos] = useState<OwnerWorkspace[]>([]);
  const [autonomy, setAutonomy] = useState<OwnerAutonomy>("auto");
  const [backend, setBackend] = useState<BackendId>(defaultBackend);
  const [model, setModel] = useState<ModelChoice>(DEFAULT_MODEL_CHOICE);
  const [cliModel, setCliModel] = useState("");
  const [cliEffort, setCliEffort] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setGoal("");
    setRepos([]);
    setAutonomy("auto");
    setBackend(defaultBackend);
    setModel(DEFAULT_MODEL_CHOICE);
    setCliModel("");
    setCliEffort("");
    setError(null);
    setSubmitting(false);
    // Reset only when the dialog opens, not when the catalog settles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const recent = useMemo(
    () =>
      open
        ? loadRecentWorkspaces()
            .filter((d) => d.startsWith("/"))
            .filter((d) => !repos.some((r) => r.dir === d))
            .slice(0, 8)
        : [],
    [open, repos],
  );

  function addRepo(dir: string) {
    setRepos((rs) => (rs.some((r) => r.dir === dir) ? rs : [...rs, { dir, role: "" }]));
  }

  async function pick() {
    const dir = await api.pickWorkspaceDir();
    if (dir) addRepo(dir);
  }

  async function submit() {
    if (!name.trim() || !goal.trim()) {
      setError(t("new.required"));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { owner, conversation } = await api.createOwner({
        name: name.trim(),
        goal: goal.trim(),
        workspaces: repos,
        autonomy,
        maxRunsPerDay: 6,
        model,
        backend,
        cliModel: backend === "pi" ? "" : cliModel,
        cliEffort: backend === "pi" ? "" : cliEffort,
      });
      onOpenChange(false);
      onCreated(owner, conversation?.id ?? null);
    } catch (e) {
      setError(String(e));
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] gap-0 overflow-y-auto p-0 sm:max-w-xl">
        <div className="px-5 pb-2 pt-5">
          <DialogTitle className="text-base">{t("new.title")}</DialogTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t("new.subtitle")}</p>
        </div>
        <div className="grid gap-4 px-5 py-3">
          <div className="grid gap-1.5">
            <Label htmlFor="new-owner-name">{t("field.name")}</Label>
            <Input
              id="new-owner-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("new.namePlaceholder")}
              autoFocus
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-owner-goal">{t("field.goal")}</Label>
            <Textarea
              id="new-owner-goal"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={t("new.goalPlaceholder")}
              className="min-h-24"
            />
          </div>
          <div className="grid gap-1.5">
            <Label>{t("repos.title")}</Label>
            <p className="text-xs text-muted-foreground">{t("new.reposHint")}</p>
            {repos.length > 0 && (
              <ul className="grid gap-1.5">
                {repos.map((r, i) => (
                  <li key={r.dir} className="flex items-center gap-2">
                    <Folder className="size-4 shrink-0 text-muted-foreground" />
                    <span className="w-48 shrink-0 truncate font-mono text-xs" title={r.dir}>
                      {shortPath(r.dir)}
                    </span>
                    <Input
                      value={r.role}
                      onChange={(e) =>
                        setRepos((rs) =>
                          rs.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)),
                        )
                      }
                      placeholder={t("repos.rolePlaceholder")}
                      className="h-8 flex-1 text-xs"
                    />
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={t("repos.unlink")}
                      onClick={() => setRepos((rs) => rs.filter((_, j) => j !== i))}
                    >
                      <X className="size-3.5" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="gap-1.5">
                    <FolderPlus className="size-3.5" />
                    {t("repos.link")}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-w-80">
                  {recent.map((d) => (
                    <DropdownMenuItem key={d} onSelect={() => addRepo(d)}>
                      <Folder className="size-3.5" />
                      <span className="truncate font-mono text-xs">{shortPath(d)}</span>
                    </DropdownMenuItem>
                  ))}
                  {recent.length > 0 && <DropdownMenuSeparator />}
                  <DropdownMenuItem onSelect={pick}>{t("repos.choose")}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>{t("field.autonomy")}</Label>
            <AutonomyPicker value={autonomy} onChange={setAutonomy} />
          </div>
          <div className="grid gap-1.5">
            <Label>{t("field.runtime")}</Label>
            <RuntimeField
              backend={backend}
              model={model}
              cliModel={cliModel}
              cliEffort={cliEffort}
              onBackend={(b) => {
                setBackend(b);
                setCliModel("");
                setCliEffort("");
              }}
              onModel={setModel}
              onCliModel={setCliModel}
              onCliEffort={setCliEffort}
            />
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
          <span className="min-w-0 text-xs text-muted-foreground">
            {error ? <span className="text-destructive">{error}</span> : t("new.footer")}
          </span>
          <div className="flex shrink-0 gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" onClick={submit} disabled={submitting}>
              {submitting ? t("new.creating") : t("new.create")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
