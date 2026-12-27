"use client";
// The owner's memory files, readable and editable in place. Rendered as
// markdown by default; Edit swaps in a plain editor. The owner re-reads these
// at the start of every run, so an edit here steers the next run.

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { FolderOpen, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useTranslation } from "@/lib/i18n";
import { markdownComponents, markdownUrlTransform } from "@/lib/markdown";
import type { Owner } from "@/lib/types";

const FILES = [
  "GOAL.md",
  "PLAYBOOK.md",
  "METHOD.md",
  "BACKLOG.md",
  "EXPERIMENTS.md",
  "FEEDBACK.md",
] as const;

export function OwnerMemory({ owner, version }: { owner: Owner; version: string }) {
  const { t } = useTranslation("owners");
  const [file, setFile] = useState<(typeof FILES)[number]>("GOAL.md");
  const [text, setText] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Don't clobber an edit in progress when the owner changes underneath.
    if (draft !== null) return;
    let alive = true;
    api
      .readOwnerFile(owner.id, file)
      .then((s) => alive && setText(s))
      .catch((e) => alive && setText(String(e)));
    return () => {
      alive = false;
    };
  }, [owner.id, file, version, draft]);

  // The settings block on top is for the machine; the Settings tab shows it.
  const body = text?.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, "") ?? null;

  async function save() {
    if (draft === null) return;
    setSaving(true);
    try {
      await api.writeOwnerFile(owner.id, file, draft);
      setText(draft);
      setDraft(null);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          size="sm"
          value={file}
          disabled={draft !== null}
          aria-label={t("tab.memory")}
          onValueChange={(f) => {
            setFile(f);
            setText(null);
          }}
          className="max-w-full overflow-x-auto scrollbar-none"
        >
          {FILES.map((f) => (
            <SegmentedControlItem key={f} value={f} className="font-mono">
              {f}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        <div className="ml-auto flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="gap-1.5"
            onClick={() => api.openPath(`${owner.homeDir}/journal`)}
          >
            <FolderOpen className="size-3.5" />
            {t("memory.journal")}
          </Button>
          {draft === null && (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => setDraft(text ?? "")}
            >
              <Pencil className="size-3.5" />
              {t("memory.edit")}
            </Button>
          )}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t(`memory.about.${file}`)}</p>
      {draft !== null ? (
        <>
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="min-h-96 font-mono text-xs leading-relaxed"
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" onClick={save} disabled={saving}>
              {t("memory.save")}
            </Button>
          </div>
        </>
      ) : (
        <div className="tactile-card prose prose-sm dark:prose-invert min-h-40 max-w-none rounded-lg border-border bg-card px-5 py-4 prose-headings:font-semibold prose-headings:tracking-tight prose-h1:mb-2 prose-h1:text-lg prose-h2:mb-1.5 prose-h2:mt-6 prose-h2:text-base prose-h3:mt-4 prose-h3:text-sm prose-code:font-medium prose-code:before:content-none prose-code:after:content-none prose-pre:bg-secondary prose-pre:text-foreground [&>:first-child]:mt-0 [&>:last-child]:mb-0">
          {body === null ? null : body.trim() ? (
            <ReactMarkdown
              remarkPlugins={[[remarkGfm, { singleTilde: false }]]}
              components={markdownComponents}
              urlTransform={markdownUrlTransform}
            >
              {body}
            </ReactMarkdown>
          ) : (
            <p className="text-muted-foreground">{t("memory.emptyFile")}</p>
          )}
        </div>
      )}
    </div>
  );
}
