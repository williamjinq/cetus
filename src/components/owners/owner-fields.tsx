"use client";
// Fields shared by the New Owner dialog and the owner's Settings tab.

import { ModelPicker } from "@/components/chat/model-picker";
import {
  BACKENDS,
  backendSupportsTuning,
  CliTuningMenu,
  useRuntimeCatalog,
} from "@/components/chat/backend-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { BackendId, ModelChoice, OwnerAutonomy } from "@/lib/types";

const AUTONOMY: OwnerAutonomy[] = ["draft", "ask", "auto"];

/** Three cards: what the owner may do without asking. */
export function AutonomyPicker({
  value,
  onChange,
}: {
  value: OwnerAutonomy;
  onChange: (v: OwnerAutonomy) => void;
}) {
  const { t } = useTranslation("owners");
  return (
    <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
      {AUTONOMY.map((a) => (
        <button
          key={a}
          type="button"
          role="radio"
          aria-checked={value === a}
          onClick={() => onChange(a)}
          className={cn(
            "rounded-lg border px-3 py-2 text-left transition-colors",
            value === a
              ? "border-foreground/60 bg-muted/50"
              : "border-border hover:bg-muted/30",
          )}
        >
          <span className="block text-sm font-medium text-foreground">
            {t(`autonomy.${a}`)}
          </span>
          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
            {t(`autonomy.${a}.hint`)}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Which runtime the owner's runs use, plus its model / tuning. */
export function RuntimeField({
  backend,
  model,
  cliModel,
  cliEffort,
  onBackend,
  onModel,
  onCliModel,
  onCliEffort,
}: {
  backend: BackendId;
  model: ModelChoice;
  cliModel: string;
  cliEffort: string;
  onBackend: (b: BackendId) => void;
  onModel: (m: ModelChoice) => void;
  onCliModel: (m: string) => void;
  onCliEffort: (e: string) => void;
}) {
  const { orderedBackends, enabledBackendIds } = useRuntimeCatalog();
  const options = orderedBackends.filter(
    (b) => enabledBackendIds.has(b.id) || b.id === backend,
  );
  const current = BACKENDS.find((b) => b.id === backend) ?? BACKENDS[0];
  const CurrentIcon = current.icon;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={backend} onValueChange={(v) => onBackend(v as BackendId)}>
        <SelectTrigger size="sm" className="w-52 gap-1.5">
          <CurrentIcon className="size-3.5" />
          <span className="truncate">{current.label}</span>
        </SelectTrigger>
        <SelectContent>
          {options.map((b) => {
            const Icon = b.icon;
            return (
              <SelectItem key={b.id} value={b.id}>
                <Icon className="size-4" />
                <span className="truncate">{b.label}</span>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
      {backend === "pi" ? (
        <ModelPicker value={model} onChange={onModel} />
      ) : backendSupportsTuning(backend) ? (
        <CliTuningMenu
          backend={backend}
          model={cliModel}
          effort={cliEffort}
          onModelChange={onCliModel}
          onEffortChange={onCliEffort}
          onMigrate={(m, e) => {
            onCliModel(m);
            onCliEffort(e);
          }}
        />
      ) : null}
    </div>
  );
}
