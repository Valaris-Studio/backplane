// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { SquareTerminal } from "lucide-react";
import { CopyButton } from "./CopyButton";
import { useDocumentationCopy } from "../use-documentation-copy";

// A prompt to paste into an agent: a terminal glyph and the copy action on a
// fine rule, the text in the mono stack below on a fill tinted from the ink.
export function TerminalPromptBlock({ prompt }: { prompt: string }) {
  const { copy } = useDocumentationCopy();
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3 border-b border-border pb-1">
        <div className="flex items-center text-ink-2" aria-hidden>
          <SquareTerminal className="size-4" />
        </div>
        <CopyButton
          text={prompt}
          label={copy.mcpReference.copyExamplePrompt}
        />
      </div>
      <pre className="mt-2 rounded-sm bg-[color-mix(in_oklab,var(--color-foreground)_6%,transparent)] px-4 py-3 font-mono text-[13px] leading-[1.6] whitespace-pre-wrap text-foreground">
        <code>{prompt}</code>
      </pre>
    </div>
  );
}
