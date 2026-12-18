"use client";
import { useState } from "react";
import { Folder, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import type { Owner, OwnerAutonomy } from "@/lib/types";
import { AutonomyPicker, RuntimeField } from "./owner-fields";
import { shortPath } from "./owner-status";

export function OwnerSettings({ owner }: { owner: Owner }) {
  const { t } = useTranslation("owners");
  const [name, setName] = useState(owner.name);
  const [goal, setGoal] = useState(owner.goal);
  const [autonomy, setAutonomy] = useState<OwnerAutonomy>(owner.autonomy);
  const [maxRuns, setMaxRuns] = useState(owner.maxRunsPerDay);
  const [backend, setBackend] = useState(owner.backend);
  const [model, setModel] = useState(owner.model);
  const [cliModel, setCliModel] = useState(owner.cliModel);
  const [cliEffort, setCliEffort] = useState(owner.cliEffort);
  const [saving, setSaving] = useState(false);
  const dirty =
    name !== owner.name ||
    goal !== owner.goal ||
    autonomy !== owner.autonomy ||
    maxRuns !== owner.maxRunsPerDay ||
    backend !== owner.backend ||
    JSON.stringify(model) !== JSON.stringify(owner.model) ||
    cliModel !== owner.cliModel ||
    cliEffort !== owner.cliEffort;

  async function save() {
    setSaving(true);
    try {
      await api.updateOwner(owner.id, {
        name,
        goal,
        autonomy,
        maxRunsPerDay: maxRuns,
        backend,
        model,
        cliModel: backend === "pi" ? "" : cliModel,
        cliEffort: backend === "pi" ? "" : cliEffort,
      });
      toast.success(t("settings.saved"));
    } catch (e) {
      toast.error(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid max-w-2xl gap-6">
      <section className="grid gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="owner-name">{t("field.name")}</Label>
          <Input id="owner-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="owner-goal">{t("field.goal")}</Label>
          <Textarea
            id="owner-goal"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            className="min-h-20"
          />
          <p className="text-xs text-muted-foreground">{t("settings.goalHint")}</p>
        </div>
        <div className="grid gap-1.5">
          <Label>{t("field.autonomy")}</Label>
          <AutonomyPicker value={autonomy} onChange={setAutonomy} />
        </div>
        <div className="grid gap-1.5">
          <Label>{t("field.maxRuns")}</Label>
          <NumberInput
            value={maxRuns}
            min={1}
            max={48}
            onValueChange={(v) => setMaxRuns(v)}
            className="w-28"
          />
          <p className="text-xs text-muted-foreground">{t("field.maxRunsHint")}</p>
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
        <div>
          <Button size="sm" onClick={save} disabled={!dirty || saving || !name.trim()}>
            {t("settings.save")}
          </Button>
        </div>
      </section>

      <LinkedRepos owner={owner} />
    </div>
  );
}

function LinkedRepos({ owner }: { owner: Owner }) {
  const { t } = useTranslation("owners");
  const [role, setRole] = useState("");

  async function add() {
    try {
      const dir = await api.pickWorkspaceDir();
      if (!dir) return;
      await api.linkOwnerWorkspace(owner.id, { dir, role: role.trim() });
      setRole("");
    } catch (e) {
      toast.error(String(e));
    }
  }

  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-medium text-foreground">{t("repos.title")}</h3>
      <p className="text-xs text-muted-foreground">{t("repos.hint")}</p>
      {owner.workspaces.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {owner.workspaces.map((w) => (
            <li key={w.dir} className="flex items-center gap-3 px-3 py-2">
              <Folder className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-xs text-foreground">
                  {shortPath(w.dir)}
                </span>
                {w.role && (
                  <span className="block truncate text-xs text-muted-foreground">{w.role}</span>
                )}
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={t("repos.unlink")}
                onClick={() =>
                  api.unlinkOwnerWorkspace(owner.id, w.dir).catch((e) => toast.error(String(e)))
                }
              >
                <X className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <Input
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder={t("repos.rolePlaceholder")}
          className="max-w-72"
        />
        <Button size="sm" variant="outline" className="gap-1.5" onClick={add}>
          <Plus className="size-3.5" />
          {t("repos.link")}
        </Button>
      </div>
    </section>
  );
}
