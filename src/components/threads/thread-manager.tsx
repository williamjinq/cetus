"use client";
import { useState } from "react";
import { toast } from "sonner";
import { BACKENDS } from "@/components/chat/backend-picker";
import { RuntimeField } from "@/components/owners/owner-fields";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTranslation } from "@/lib/i18n";
import { api } from "@/lib/api";
import { useCoordinatorStore } from "@/lib/coordinator";
import type { ThreadManager } from "@/lib/types";

/** Header button + dialog for who manages threads: the runtime and model used
 *  in every folder, and the user's standing instructions to it. Both apply
 *  from the manager's next reply. */
export function ThreadManagerButton() {
  const { t } = useTranslation("board");
  const manager = useCoordinatorStore((s) => s.manager);
  const setManager = useCoordinatorStore((s) => s.setManager);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ThreadManager | null>(null);
  const [text, setText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!manager) return null;
  const runtime =
    BACKENDS.find((b) => b.id === manager.backend) ?? BACKENDS[0];
  const picked = draft ?? manager;

  function show() {
    setDraft(null);
    setLoaded(false);
    setOpen(true);
    api
      .coordinatorInstructions()
      .then((saved) => {
        setText(saved);
        setLoaded(true);
      })
      .catch((e) => toast.error(String(e)));
  }

  async function save() {
    if (!loaded || saving) return;
    setSaving(true);
    try {
      await api.setCoordinatorInstructions(text);
      if (draft) setManager(await api.setThreadManager(draft));
      setOpen(false);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="xs"
            data-testid="thread-manager"
            onClick={show}
            className="shrink-0 gap-1.5 text-muted-foreground"
          >
            <runtime.icon className="size-3.5" />
            {runtime.label}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{t("manager.tooltip")}</TooltipContent>
      </Tooltip>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("manager.title")}</DialogTitle>
            <DialogDescription>{t("manager.hint")}</DialogDescription>
          </DialogHeader>
          <RuntimeField
            backend={picked.backend}
            cliModel={picked.cliModel}
            cliEffort={picked.cliEffort}
            onBackend={(backend) =>
              setDraft({ backend, cliModel: "", cliEffort: "" })
            }
            onCliModel={(cliModel) =>
              setDraft((d) => ({ ...(d ?? manager), cliModel }))
            }
            onCliEffort={(cliEffort) =>
              setDraft((d) => ({ ...(d ?? manager), cliEffort }))
            }
          />
          <div className="grid gap-1.5">
            <Label htmlFor="thread-manager-instructions">
              {t("coordinator.instructions")}
            </Label>
            <Textarea
              id="thread-manager-instructions"
              value={text}
              disabled={!loaded}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void save();
                }
              }}
              placeholder={t("coordinator.instructions.placeholder")}
              className="min-h-32 text-sm"
            />
            <p className="text-xs text-muted-foreground">
              {t("coordinator.instructions.hint")}
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("coordinator.instructions.cancel")}
            </Button>
            <Button onClick={save} disabled={!loaded || saving}>
              {t("coordinator.instructions.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
