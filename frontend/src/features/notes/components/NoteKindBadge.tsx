// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Bot } from "lucide-react";
import { StatusLabel } from "@/components/signal";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { cn } from "@/lib/utils";
import {
  NOTE_KIND_META,
  isAgentNote,
  isBadgedKind,
  isKnownFailureClass,
  failureClassLabelKey,
  failureClassDescriptionKey,
  type NoteKind,
} from "../lib/noteKinds";

interface NoteKindBadgeProps {
  kind: string;
  failureClass?: string | null;
  className?: string;
  /** Leads with a separator, for a place inside a line of facts that already has words before it. */
  separated?: boolean;
  /**
   * False inside a control that is itself the target (a note row is one button):
   * the words stay, their focusable explanations do not nest inside it; the row
   * carries them instead (`NoteKindExplanation`).
   */
  explained?: boolean;
}

// The same explanations the words' tooltips give, as one sentence per marker, or null
// for a person's plain note (which shows no marker).
export function useNoteKindExplanation(kind: string, failureClass?: string | null): string | null {
  const { t } = useTranslation();
  const parts: string[] = [];
  if (isAgentNote(kind)) parts.push(t("notes.agentBadgeTooltip"));
  if (isBadgedKind(kind)) parts.push(t(NOTE_KIND_META[kind as NoteKind].descriptionKey));
  if (failureClass && isKnownFailureClass(failureClass)) parts.push(t(failureClassDescriptionKey(failureClass)));
  return parts.length ? parts.join(" ") : null;
}

// A row's marker explanation without a control inside the row: it describes the row's link (via
// the link's aria-describedby) and appears under it on keyboard focus of that link (the row is the
// `group`) and on hover of the marker (`peer`). Render it right after the marker, inside the row's
// `relative` box. aria-hidden keeps it out of any name; a directly referenced description still reads it.
export function NoteKindExplanation({ id, children }: { id: string; children: string }) {
  return (
    <span
      id={id}
      role="tooltip"
      aria-hidden="true"
      className="pointer-events-none absolute top-full left-2 z-20 mt-1 hidden w-max max-w-[min(28rem,calc(100%-1rem))] rounded-[var(--radius-sm)] border border-border bg-popover px-3 py-2 text-left text-small whitespace-normal text-popover-foreground shadow-float group-has-[:focus-visible]:block peer-hover:block"
    >
      {children}
    </span>
  );
}

// Surfaces the note's type and, above all, whether a runner or a person wrote
// it, as words rather than pills. Each word keeps its RichTooltip (portal +
// position:fixed) so the explanation is never clipped by a row's overflow or
// line clamp. A failure class is a failure, so it alone carries the failure lamp.
export function NoteKindBadge({ kind, failureClass, className, separated = false, explained = true }: NoteKindBadgeProps) {
  const { t } = useTranslation();
  const explain = (summary: string, word: ReactNode) =>
    explained ? (
      <RichTooltip summary={summary} side="top">
        {word}
      </RichTooltip>
    ) : (
      word
    );
  const agentic = isAgentNote(kind);
  const meta = isBadgedKind(kind) ? NOTE_KIND_META[kind as NoteKind] : null;
  const showFailure = !!failureClass && isKnownFailureClass(failureClass);

  const words: { key: string; node: ReactNode }[] = [];
  if (agentic) {
    words.push({
      key: "agent",
      node: explain(
        t("notes.agentBadgeTooltip"),
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <Bot aria-hidden="true" className="size-3.5" />
          {t("notes.agentBadge")}
        </span>,
      ),
    });
  }
  if (meta) {
    words.push({
      key: "kind",
      node: explain(t(meta.descriptionKey), <span>{t(meta.labelKey)}</span>),
    });
  }
  if (showFailure) {
    words.push({
      key: "failure",
      node: explain(
        t(failureClassDescriptionKey(failureClass as never)),
        <StatusLabel kind="failure">{t(failureClassLabelKey(failureClass as never))}</StatusLabel>,
      ),
    });
  }

  if (words.length === 0) return null;

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-2 gap-y-1", className)}>
      {words.map((word, index) => (
        <Fragment key={word.key}>
          {separated || index > 0 ? (
            <span aria-hidden="true" className="text-muted-foreground">
              ·
            </span>
          ) : null}
          {word.node}
        </Fragment>
      ))}
    </span>
  );
}
