// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Reuse the documentation design tokens without adding a second syntax
// highlighting dependency. A dedicated highlighter remains an explicit future
// enhancement.

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { copyTextToClipboard } from "@/lib/clipboard";
import { useDocumentationCopy } from "../use-documentation-copy";

interface CodeExampleProps {
  title?: string;
  language: string;
  children: string;
  className?: string;
}

const COPY_CONFIRMATION_MS = 1400;

// The language and title on a fine rule with the copy action beside them, the
// code below in the mono stack on a fill tinted from the ink, so it reads on
// the paper in both themes. The element tree is what the agent export reads.
export function CodeExample({
  title,
  language,
  children,
  className,
}: CodeExampleProps) {
  const [copied, setCopied] = useState(false);
  const { copy } = useDocumentationCopy();

  async function handleCopy() {
    const copiedSuccessfully = await copyTextToClipboard(children);
    if (!copiedSuccessfully) return;
    setCopied(true);
    toast.success(copy.shell.copiedToast);
    window.setTimeout(() => setCopied(false), COPY_CONFIRMATION_MS);
  }

  return (
    <figure className={cn("my-6 min-w-0 font-sans", className)}>
      <header className="flex items-center justify-between gap-3 border-b border-border pb-1">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <span data-doc-technical className="shrink-0 font-data text-figure text-ink-2">
            {language}
          </span>
          {title ? (
            <figcaption className="truncate text-small font-medium text-foreground">
              {title}
            </figcaption>
          ) : null}
        </div>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copy.shell.copyCode}
          className="inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-sm px-2 text-small font-semibold text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? (
            <>
              <Check className="size-3.5" aria-hidden />
              {copy.shell.copiedCode}
            </>
          ) : (
            <>
              <Copy className="size-3.5" aria-hidden />
              {copy.shell.copyCode}
            </>
          )}
        </button>
      </header>
      <pre className="mt-2 overflow-x-auto rounded-sm bg-[color-mix(in_oklab,var(--color-foreground)_6%,transparent)] px-4 py-3 text-[13px] leading-[1.6] text-foreground">
        <code data-language={language} className="font-mono">
          {children}
        </code>
      </pre>
    </figure>
  );
}
