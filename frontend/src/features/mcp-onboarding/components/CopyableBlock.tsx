// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { Notice } from "@/features/auth/components/Notice";

// A command or configuration to hand to an agent: its label on a fine rule,
// the copy action beside it, the text in the mono stack below. The copy
// button's accessible name is caller-supplied, because a wizard step shows
// several blocks and "Copy" alone would leave them indistinguishable in a
// screen reader's button list; the visible word says what just happened.
export function CopyableBlock({
  label,
  value,
  copyLabel,
  testid,
  className,
}: {
  label: string;
  value: string;
  copyLabel: string;
  testid?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const [copyFailed, setCopyFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const copy = async () => {
    const copiedSuccessfully = await copyTextToClipboard(value);
    setCopyFailed(!copiedSuccessfully);
    setCopied(copiedSuccessfully);
    clearTimeout(resetTimer.current);
    if (!copiedSuccessfully) return;
    resetTimer.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-border pb-1">
        <span className="min-w-0 text-small font-semibold text-ink-2">{label}</span>
        <button
          type="button"
          onClick={copy}
          aria-label={copyLabel}
          className="inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-sm px-2 text-small font-semibold text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3.5"
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          <span aria-hidden>{copied ? t("mcpOnboarding.copied") : t("common.copy")}</span>
        </button>
        {/* A bare live region, not role="status": a step's own status region stays the only one. */}
        <span aria-live="polite" className="sr-only">
          {copied ? t("mcpOnboarding.copied") : ""}
        </span>
      </div>
      {copyFailed ? <Notice className="mt-2">{t("mcpOnboarding.copyFailed")}</Notice> : null}
      <pre
        tabIndex={0}
        data-testid={testid}
        className="mt-2 max-h-64 overflow-auto rounded-sm bg-surface-1 px-3.5 py-3 font-mono text-figure leading-[1.6] break-words whitespace-pre-wrap text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {value}
      </pre>
    </div>
  );
}
