// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { cn } from "@/lib/utils";

// A prompt is prose a person wrote for an agent, with code woven through it.
// Fenced blocks are kept whole (template actions inside them stay part of the
// block); outside them, Go template actions ({{.CardID}}, {{index .ContextSources "x"}})
// and inline `code` are lifted into the code stack. Nothing is added or dropped:
// the rendered text is the stored text, character for character.
const FENCED_BLOCK = /```[\s\S]*?```/g;
const INLINE_CODE = /\{\{[\s\S]*?\}\}|`[^`\n]+`/g;

type PromptSegment = { kind: "prose" | "inline" | "block"; text: string };

function splitByPattern(
  text: string,
  pattern: RegExp,
  matchKind: PromptSegment["kind"],
  restKind: PromptSegment["kind"],
): PromptSegment[] {
  const segments: PromptSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > cursor) segments.push({ kind: restKind, text: text.slice(cursor, start) });
    segments.push({ kind: matchKind, text: match[0] });
    cursor = start + match[0].length;
  }
  if (cursor < text.length) segments.push({ kind: restKind, text: text.slice(cursor) });
  return segments;
}

export function splitPromptText(content: string): PromptSegment[] {
  return splitByPattern(content, FENCED_BLOCK, "block", "prose").flatMap((segment) =>
    segment.kind === "block" ? [segment] : splitByPattern(segment.text, INLINE_CODE, "inline", "prose"),
  );
}

export function PromptText({ content, className }: { content: string; className?: string }) {
  return (
    <div
      className={cn(
        "max-w-[68ch] whitespace-pre-wrap font-prose text-prose text-foreground [overflow-wrap:anywhere]",
        className,
      )}
    >
      {splitPromptText(content).map((segment, index) =>
        segment.kind === "block" ? (
          <pre
            key={index}
            className="my-[4px] whitespace-pre-wrap rounded-[var(--radius-cap)] bg-surface-1 px-[12px] py-[8px] font-mono text-[13px] leading-[20px]"
          >
            <code>{segment.text}</code>
          </pre>
        ) : segment.kind === "inline" ? (
          <code
            key={index}
            className="rounded-[2px] bg-surface-1 px-[3px] font-mono text-[0.8em] text-foreground"
          >
            {segment.text}
          </code>
        ) : (
          segment.text
        ),
      )}
    </div>
  );
}
