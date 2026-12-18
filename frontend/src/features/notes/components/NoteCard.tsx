// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Pin } from "lucide-react";
import { NoteStamp } from "./NoteStamp";
import type { NoteSummary } from "@/types/note";
import { NoteKindBadge, NoteKindExplanation, useNoteKindExplanation } from "./NoteKindBadge";
import { isPlainActivation } from "../utils/plain-activation";

interface NoteCardProps {
  note: NoteSummary;
  /** The note's own address (?note=<id>): for a new tab, a middle click or a copied link. */
  href: string;
  authorName: string;
  onOpen: () => void;
}

// The grid view's entry: the same facts as a row, with room for the preview to run
// three lines. A rule above, no box: the columns are the only structure. The title is the
// entry's one control, a link stretched over it, as in the row.
export function NoteCard({ note, href, authorName, onOpen }: NoteCardProps) {
  const { t } = useTranslation();
  const explanation = useNoteKindExplanation(note.kind, note.failure_class);
  const explanationId = useId();
  const pinnedId = useId();
  const describedBy = [note.pinned ? pinnedId : null, explanation ? explanationId : null].filter(Boolean).join(" ");

  return (
    <div
      data-note-entry
      className="group relative grid h-full w-full content-start gap-2 border-t border-border px-2 pt-3.5 pb-4 transition-colors duration-150 ease-out hover:bg-surface-1 has-[:focus-visible]:bg-surface-1"
    >
      <span className="flex min-w-0 items-start gap-2">
        <Link
          to={href}
          aria-describedby={describedBy || undefined}
          onClick={(event) => {
            if (!isPlainActivation(event)) return;
            event.preventDefault();
            onOpen();
          }}
          className="line-clamp-2 min-w-0 flex-1 text-row font-semibold text-foreground after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          {note.title}
        </Link>
        {note.pinned ? (
          <>
            <Pin aria-hidden="true" className="mt-1 size-3.5 shrink-0 text-foreground" />
            <span id={pinnedId} className="sr-only">{t("notes.reading.pinned")}</span>
          </>
        ) : null}
      </span>
      <NoteKindBadge kind={note.kind} failureClass={note.failure_class} explained={false} className="peer relative z-[1] justify-self-start text-[13px] text-ink-2" />
      {explanation ? <NoteKindExplanation id={explanationId}>{explanation}</NoteKindExplanation> : null}
      <span className="line-clamp-3 text-[13.5px] leading-5 text-ink-2">
        {note.preview || t("notes.contentOptionalPlaceholder")}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
        <span>{authorName}</span>
        <span aria-hidden="true">·</span>
        <NoteStamp kind="updated" at={note.updated_at} className="relative z-[1] tabular-nums" />
      </span>
    </div>
  );
}
