"use client";

/* Hallmark · pre-emit critique: P5 H5 E4 S5 R5 V4
 * genre: modern-minimal · macrostructure: Workbench · designed-as-app */
// Full-window settings screen. Renders over the whole app (sidebar included)
// as a dedicated page rather than a modal dialog, with a left section rail and
// a scrollable content pane. Opened from the sidebar, the command palette, or
// ⌘, ; closed with Back or Esc.
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/lib/i18n";
import { api } from "@/lib/api";
import type {
  CustomModel,
  CustomProvider,
  CustomProviderView,
} from "@/lib/types";
import { REASONING_LEVELS } from "@/lib/types";
import {
  SectionHeading,
  SettingsGroup,
  SettingsSubheading,
} from "../settings-controls";

// =============================================================================
// Models (built-in DeepSeek + custom OpenAI-compatible providers)
// =============================================================================

/** Blank editor draft for a new provider. */
function emptyProviderDraft(): CustomProvider {
  return { id: "", name: "", baseUrl: "", models: [] };
}

function emptyModelDraft(): CustomModel {
  return {
    id: "",
    name: "",
    vision: false,
    reasoning: false,
    thinkingLevels: {},
    thinkingFormat: "",
    contextWindow: 0,
    maxTokens: 0,
    inputPrice: null,
    outputPrice: null,
    cacheReadPrice: null,
  };
}

function parseOptionalPrice(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Effort-field shapes the pi runtime can emit (compat.thinkingFormat).
 *  Vendor names are product identifiers — left untranslated. */
const THINKING_FORMATS: { id: string; label: string }[] = [
  { id: "", label: "reasoning_effort" },
  { id: "deepseek", label: "DeepSeek (thinking.type)" },
  { id: "openrouter", label: "OpenRouter (reasoning.effort)" },
  { id: "together", label: "Together" },
];

export function ModelsSection({
  open,
  storedProviders,
  onSaved,
}: {
  open: boolean;
  storedProviders: string[];
  onSaved: () => void;
}) {
  const { t } = useTranslation("settings");
  const { t: tc } = useTranslation("common");
  const [providers, setProviders] = useState<CustomProviderView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // null = list view; a draft = the add/edit form ("" id = new provider).
  const [draft, setDraft] = useState<CustomProvider | null>(null);
  // undefined = untouched (keep the stored key); "" = clear; else replace.
  const [draftKey, setDraftKey] = useState<string | undefined>(undefined);
  const [editingHasKey, setEditingHasKey] = useState(false);

  // Built-in DeepSeek key + optional custom endpoint.
  const [dsMasked, setDsMasked] = useState<string | null>(null);
  const [dsPending, setDsPending] = useState<string | null>(null);
  const [dsBusy, setDsBusy] = useState(false);
  const [dsCopied, setDsCopied] = useState(false);
  const [dsUrl, setDsUrl] = useState("");
  const [dsUrlSaved, setDsUrlSaved] = useState("");
  const [dsUrlBusy, setDsUrlBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setProviders(await api.listCustomProviders());
    } catch (e) {
      setError(String(e));
    }
  }, []);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  useEffect(() => {
    setDsPending(null);
    api
      .listApiKeysMasked()
      .then((m) => setDsMasked(m.deepseek ?? null))
      .catch((e) => setError(String(e)));
  }, [storedProviders]);

  useEffect(() => {
    if (!open) return;
    api
      .getDeepseekBaseUrl()
      .then((u) => {
        setDsUrl(u);
        setDsUrlSaved(u);
      })
      .catch(() => {});
  }, [open]);

  const dsStored = storedProviders.includes("deepseek") || dsMasked != null;
  const dsEditing = dsPending != null;

  async function copyDeepseekKey() {
    setError(null);
    try {
      const key = await api.revealApiKey("deepseek");
      if (!key) return;
      await navigator.clipboard.writeText(key);
      setDsCopied(true);
      window.setTimeout(() => setDsCopied(false), 1500);
    } catch (e) {
      setError(String(e));
    }
  }

  async function saveDeepseekKey() {
    const v = dsPending?.trim() ?? "";
    if (!v) return;
    setDsBusy(true);
    setError(null);
    try {
      await api.setApiKey("deepseek", v);
      const next = await api.listApiKeysMasked().catch(() => null);
      if (next) setDsMasked(next.deepseek ?? null);
      setDsPending(null);
      onSaved();
    } catch (e) {
      setError(String(e));
    } finally {
      setDsBusy(false);
    }
  }

  async function removeDeepseekKey() {
    setDsBusy(true);
    setError(null);
    try {
      await api.deleteApiKey("deepseek");
      setDsMasked(null);
      setDsPending(null);
      onSaved();
    } catch (e) {
      setError(String(e));
    } finally {
      setDsBusy(false);
    }
  }

  async function saveDsUrl() {
    setDsUrlBusy(true);
    setError(null);
    try {
      const v = dsUrl.trim();
      await api.setDeepseekBaseUrl(v);
      setDsUrl(v);
      setDsUrlSaved(v);
    } catch (e) {
      setError(String(e));
    } finally {
      setDsUrlBusy(false);
    }
  }

  function startAdd() {
    setDraft({ ...emptyProviderDraft(), models: [emptyModelDraft()] });
    setDraftKey(undefined);
    setEditingHasKey(false);
    setError(null);
  }

  function startEdit(p: CustomProviderView) {
    setDraft({
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      models: p.models.map((m) => ({ ...m })),
    });
    setDraftKey(undefined);
    setEditingHasKey(p.hasKey);
    setError(null);
  }

  function updateDraftModel(index: number, patch: Partial<CustomModel>) {
    setDraft((d) =>
      d
        ? {
            ...d,
            models: d.models.map((m, i) =>
              i === index ? { ...m, ...patch } : m,
            ),
          }
        : d,
    );
  }

  async function saveDraft() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      await api.upsertCustomProvider(
        { ...draft, models: draft.models.filter((m) => m.id.trim()) },
        draftKey,
      );
      setDraft(null);
      await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    setError(null);
    try {
      await api.deleteCustomProvider(id);
      await load();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <SectionHeading
        title={t("models.title")}
        description={t("models.description")}
      />

      {/* Built-in DeepSeek key + optional custom endpoint. */}
      <Card className="mt-6 gap-5 px-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <label htmlFor="key-deepseek" className="font-medium">
              {t("providers.deepseek")}
              <span className="ml-2 font-mono text-2xs text-muted-foreground">
                DEEPSEEK_API_KEY
              </span>
            </label>
            {dsStored && !dsEditing && (
              <Badge variant="success">{t("apiKeys.stored")}</Badge>
            )}
            {dsEditing && (
              <Badge variant="warning">{t("apiKeys.unsaved")}</Badge>
            )}
          </div>
          <div className="flex gap-2">
            {dsStored && !dsEditing ? (
              <>
                <div className="flex h-8 min-w-0 flex-1 items-center truncate rounded-md border border-input bg-well px-2.5 font-mono text-sm text-muted-foreground shadow-[inset_0_1px_2px_var(--well-shade)]">
                  {dsMasked ?? "•••"}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={copyDeepseekKey}
                  disabled={dsBusy}
                  className="gap-1.5"
                >
                  {dsCopied ? (
                    <>
                      <Check className="size-3.5" />
                      {tc("action.copied")}
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      {tc("action.copy")}
                    </>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDsPending("")}
                  disabled={dsBusy}
                >
                  {t("apiKeys.replace")}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={removeDeepseekKey}
                  disabled={dsBusy}
                >
                  {tc("action.remove")}
                </Button>
              </>
            ) : (
              <>
                <Input
                  id="key-deepseek"
                  type={dsStored ? "password" : "text"}
                  placeholder="sk-…"
                  value={dsPending ?? ""}
                  autoFocus={dsEditing}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (dsPending ?? "").trim()) {
                      e.preventDefault();
                      saveDeepseekKey();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setDsPending(null);
                    }
                  }}
                  onChange={(e) => setDsPending(e.target.value)}
                  disabled={dsBusy}
                  className="h-8 font-mono"
                />
                {(dsPending ?? "").trim().length > 0 && (
                  <Button size="sm" onClick={saveDeepseekKey} disabled={dsBusy}>
                    {tc("action.save")}
                  </Button>
                )}
                {dsStored && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setDsPending(null)}
                    disabled={dsBusy}
                  >
                    {tc("action.cancel")}
                  </Button>
                )}
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("models.deepseek.hint")}
          </p>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <label htmlFor="deepseek-base-url" className="font-medium">
              {t("apiKeys.deepseekUrl.label")}
            </label>
            {dsUrl.trim() !== dsUrlSaved && (
              <Badge variant="warning">{t("apiKeys.unsaved")}</Badge>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              id="deepseek-base-url"
              type="text"
              placeholder="https://api.deepseek.com"
              value={dsUrl}
              onKeyDown={(e) => {
                if (e.key === "Enter" && dsUrl.trim() !== dsUrlSaved) {
                  e.preventDefault();
                  saveDsUrl();
                }
              }}
              onChange={(e) => setDsUrl(e.target.value)}
              disabled={dsUrlBusy}
              className="h-8 font-mono"
            />
            {dsUrl.trim() !== dsUrlSaved && (
              <Button size="sm" onClick={saveDsUrl} disabled={dsUrlBusy}>
                {tc("action.save")}
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("apiKeys.deepseekUrl.hint")}
          </p>
        </div>
      </Card>

      {/* Custom OpenAI-compatible providers. */}
      <div className="mt-8">
        <SettingsSubheading
          title={t("models.custom.title")}
          description={t("models.custom.description")}
        />

        {draft === null ? (
          <>
            {providers.length === 0 ? (
              <Card className="mt-3 items-center px-4 py-6 text-center text-muted-foreground">
                {t("models.empty")}
              </Card>
            ) : (
            <SettingsGroup className="mt-3">
            {providers.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{p.name}</span>
                    {!p.hasKey && (
                      <Badge variant="warning">{t("models.noKey")}</Badge>
                    )}
                  </div>
                  <p className="truncate font-mono text-xs text-muted-foreground">
                    {p.baseUrl}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {p.models.map((m) => m.name || m.id).join(" · ")}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => startEdit(p)}
                    disabled={busy}
                  >
                    {tc("action.edit")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => remove(p.id)}
                    disabled={busy}
                  >
                    {tc("action.remove")}
                  </Button>
                </div>
              </div>
            ))}
            </SettingsGroup>
            )}
          <Button
            size="sm"
            variant="outline"
            className="mt-4 gap-1.5"
            onClick={startAdd}
          >
            <Plus className="size-3.5" />
            {t("models.add")}
          </Button>
          <p className="mt-4 text-xs text-muted-foreground">
            {t("models.footnote")}
          </p>
        </>
      ) : (
        <Card className="mt-3 gap-4 px-4">
          <div className="space-y-1.5">
            <Label htmlFor="cm-name" className="font-medium">
              {t("models.name.label")}
            </Label>
            <Input
              id="cm-name"
              value={draft.name}
              placeholder={t("models.name.placeholder")}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cm-url" className="font-medium">
              {t("models.baseUrl.label")}
            </Label>
            <Input
              id="cm-url"
              value={draft.baseUrl}
              placeholder="https://api.example.com/v1"
              className="font-mono"
              onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              {t("models.baseUrl.hint")}
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cm-key" className="font-medium">
              {t("models.key.label")}
            </Label>
            <Input
              id="cm-key"
              type="password"
              value={draftKey ?? ""}
              placeholder={
                editingHasKey && draftKey === undefined
                  ? t("models.key.keepStored")
                  : t("models.key.placeholder")
              }
              className="font-mono"
              onChange={(e) => setDraftKey(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">
              {t("models.models.label")}
            </span>
            <div className="space-y-2">
              {draft.models.map((m, i) => (
                <div
                  key={i}
                  className="space-y-2 rounded-md border border-border p-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Input
                      value={m.id}
                      placeholder={t("models.model.idPlaceholder")}
                      className="font-mono"
                      onChange={(e) =>
                        updateDraftModel(i, { id: e.target.value })
                      }
                    />
                    <Input
                      value={m.name}
                      placeholder={t("models.model.namePlaceholder")}
                      onChange={(e) =>
                        updateDraftModel(i, { name: e.target.value })
                      }
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          models: draft.models.filter((_, j) => j !== i),
                        })
                      }
                      aria-label={tc("action.remove")}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <Switch
                        checked={m.vision}
                        onCheckedChange={(v) =>
                          updateDraftModel(i, { vision: v })
                        }
                      />
                      {t("models.model.vision")}
                    </label>
                    <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                      <Switch
                        checked={m.reasoning}
                        onCheckedChange={(v) =>
                          updateDraftModel(
                            i,
                            v
                              ? {
                                  reasoning: true,
                                  // DeepSeek-like default set; toggle levels
                                  // below to match the endpoint.
                                  thinkingLevels: Object.keys(m.thinkingLevels)
                                    .length
                                    ? m.thinkingLevels
                                    : { off: "", high: "", max: "" },
                                }
                              : { reasoning: false },
                          )
                        }
                      />
                      {t("models.model.reasoning")}
                    </label>
                    {m.reasoning && (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">
                          {t("models.model.format")}
                        </span>
                        <Select
                          value={
                            m.thinkingFormat === "" ? "std" : m.thinkingFormat
                          }
                          onValueChange={(v) =>
                            updateDraftModel(i, {
                              thinkingFormat: v === "std" ? "" : v,
                            })
                          }
                        >
                          <SelectTrigger
                            size="sm"
                            className="h-7 w-auto text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {THINKING_FORMATS.map((f) => (
                              <SelectItem
                                key={f.id || "std"}
                                value={f.id || "std"}
                              >
                                {f.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <span className="text-xs text-muted-foreground">
                      {t("models.model.pricingLabel")}
                    </span>
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      value={m.inputPrice ?? ""}
                      placeholder={t("models.model.inputPrice")}
                      className="h-7 w-24 font-mono text-xs"
                      onChange={(e) =>
                        updateDraftModel(i, {
                          inputPrice: parseOptionalPrice(e.target.value),
                        })
                      }
                    />
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      value={m.outputPrice ?? ""}
                      placeholder={t("models.model.outputPrice")}
                      className="h-7 w-24 font-mono text-xs"
                      onChange={(e) =>
                        updateDraftModel(i, {
                          outputPrice: parseOptionalPrice(e.target.value),
                        })
                      }
                    />
                    <Input
                      type="number"
                      step="any"
                      min="0"
                      value={m.cacheReadPrice ?? ""}
                      placeholder={t("models.model.cacheReadPrice")}
                      className="h-7 w-24 font-mono text-xs"
                      onChange={(e) =>
                        updateDraftModel(i, {
                          cacheReadPrice: parseOptionalPrice(e.target.value),
                        })
                      }
                    />
                  </div>
                  {m.reasoning && (
                    <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3">
                      {REASONING_LEVELS.map((lvl) => {
                        const enabled = lvl in m.thinkingLevels;
                        return (
                          <div key={lvl} className="flex items-center gap-1.5">
                            <Switch
                              checked={enabled}
                              onCheckedChange={(v) => {
                                const next = { ...m.thinkingLevels };
                                if (v) next[lvl] = next[lvl] ?? "";
                                else delete next[lvl];
                                updateDraftModel(i, { thinkingLevels: next });
                              }}
                            />
                            <span className="w-14 shrink-0 font-mono text-xs text-muted-foreground">
                              {lvl}
                            </span>
                            {enabled && lvl !== "off" && (
                              <Input
                                value={m.thinkingLevels[lvl] ?? ""}
                                placeholder={lvl}
                                className="h-6 min-w-0 flex-1 font-mono text-xs"
                                onChange={(e) => {
                                  const next = { ...m.thinkingLevels };
                                  next[lvl] = e.target.value;
                                  updateDraftModel(i, { thinkingLevels: next });
                                }}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="gap-1.5"
              onClick={() =>
                setDraft({
                  ...draft,
                  models: [...draft.models, emptyModelDraft()],
                })
              }
            >
              <Plus className="size-3.5" />
              {t("models.model.add")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("models.model.visionHint")}
            </p>
            <p className="text-xs text-muted-foreground">
              {t("models.model.reasoningHint")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={saveDraft} disabled={busy}>
              {tc("action.save")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDraft(null)}
              disabled={busy}
            >
              {tc("action.cancel")}
            </Button>
          </div>
        </Card>
      )}
      </div>

      {error && <div className="mt-4 text-xs text-destructive">{error}</div>}
    </section>
  );
}
