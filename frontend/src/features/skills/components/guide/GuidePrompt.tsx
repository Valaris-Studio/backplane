// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { promptSafeValues, type GuidePromptValues } from "./prompt-values";

export type GuidePromptKey =
  | "installBoard"
  | "installAll"
  | "saveFromThread"
  | "improve"
  | "import"
  | "cardInstruction";

const COPIED_FEEDBACK_MS = 2000;

export function GuidePrompt({
  promptKey,
  values,
}: {
  promptKey: GuidePromptKey;
  values: GuidePromptValues;
}) {
  const { t } = useTranslation();
  return (
    <CopyablePrompt
      topic={t(`skills.guide.promptTopics.${promptKey}`)}
      prompt={t(`skills.guide.prompts.${promptKey}`, promptSafeValues(values))}
    />
  );
}

// A prompt as one row: what it is for, a disclosure for the full text, and
// copy. Prompts come in bulk and most people copy without reading, so the
// text starts closed. It stays in the document either way so the disclosure
// always has something to control. The copy label shows from an `@md`
// container up.
export function CopyablePrompt({
  topic,
  prompt,
}: {
  topic: string;
  prompt: string;
}) {
  const { t } = useTranslation();
  const baseId = useId();
  const [isShown, setIsShown] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const topicId = `${baseId}-topic`;
  const textId = `${baseId}-text`;

  const copy = async () => {
    const copiedSuccessfully = await copyTextToClipboard(prompt);
    setCopied(copiedSuccessfully);
    setCopyFailed(!copiedSuccessfully);
    clearTimeout(copiedTimer.current);
    if (copiedSuccessfully) {
      copiedTimer.current = setTimeout(
        () => setCopied(false),
        COPIED_FEEDBACK_MS,
      );
      return;
    }
    // A refused copy leaves selecting by hand as the only way to the text.
    setIsShown(true);
  };

  return (
    <div className="overflow-hidden rounded-[var(--radius-md)] border border-border/70 bg-[color:var(--color-surface-2)]">
      <div className="flex min-h-9 items-center gap-0.5 pl-3 pr-1">
        <span
          id={topicId}
          className="min-w-0 flex-1 py-1.5 text-xs font-medium leading-snug text-foreground"
        >
          {topic}
        </span>
        <button
          type="button"
          aria-expanded={isShown}
          aria-controls={textId}
          aria-describedby={topicId}
          onClick={() => setIsShown((shown) => !shown)}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-cap)] px-2 text-xs font-medium text-muted-foreground transition-[background-color,color] duration-200 hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t(isShown ? "skills.guide.hidePrompt" : "skills.guide.showPrompt")}
          <ChevronDown
            aria-hidden
            className={cn(
              "h-3.5 w-3.5 motion-safe:transition-transform motion-safe:duration-200",
              isShown && "rotate-180",
            )}
          />
        </button>
        <Button
          variant="ghost"
          size="sm"
          onClick={copy}
          aria-label={t("a11y.skills.copyPrompt", { topic })}
          className="h-7 shrink-0 gap-1.5 px-2 text-foreground"
        >
          {copied ? (
            <Check className="text-success motion-safe:animate-pop-in" />
          ) : (
            <Copy />
          )}
          <span className="hidden @md:inline">{t("common.copy")}</span>
        </Button>
      </div>
      {/* Mounted before anything is copied: a live region that appears with
          its message is often not read out. */}
      <p role="status" className="sr-only">
        {copied ? t("skills.guide.promptCopied") : ""}
      </p>
      {copyFailed ? (
        <p role="alert" className="px-3 pb-2 text-sm text-destructive">
          {t("mcpOnboarding.copyFailed")}
        </p>
      ) : null}
      <pre
        id={textId}
        hidden={!isShown}
        tabIndex={0}
        className="max-h-64 overflow-auto whitespace-pre-wrap break-words border-t border-border/60 bg-[color:var(--color-muted)] px-3 py-2.5 font-mono text-[0.78rem] leading-[1.6] text-foreground"
      >
        {prompt}
      </pre>
    </div>
  );
}
