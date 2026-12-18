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

interface NoteRowProps {
  note: NoteSummary;
  /** The note's own address (?note=<id>): for a new tab, a middle click or a copied link. */
  href: string;
  authorName: string;
  onOpen: () => void;
}

// The title is the row's one control: a link to the note's address, stretched over the row,
// named by the title alone. A plain click opens the note in place, as the list always did.
// The marker and the times sit above the stretch so their explanations show on hover.
export function NoteRow({ note, href, authorName, onOpen }: NoteRowProps) {
  const { t } = useTranslation();
  const explanation = useNoteKindExplanation(note.kind, note.failure_class);
  const explanationId = useId();
  const pinnedId = useId();
  const describedBy = [note.pinned ? pinnedId : null, explanation ? explanationId : null].filter(Boolean).join(" ");

  return (
    <div
      data-note-entry
      className="group relative grid min-h-[44px] w-full grid-cols-[minmax(0,1fr)] items-center gap-x-5 gap-y-0.5 px-2 py-2.5 transition-colors duration-150 ease-out hover:bg-surface-1 has-[:focus-visible]:bg-surface-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_auto] md:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_11rem_12rem]"
    >
      <span className="grid min-w-0 gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          {note.pinned ? (
            <>
              <Pin aria-hidden="true" className="size-3.5 shrink-0 text-foreground" />
              <span id={pinnedId} className="sr-only">{t("notes.reading.pinned")}</span>
            </>
          ) : null}
          <Link
            to={href}
            aria-describedby={describedBy || undefined}
            onClick={(event) => {
              if (!isPlainActivation(event)) return;
              event.preventDefault();
              onOpen();
            }}
            className="truncate text-row font-semibold text-foreground after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
          >
            {note.title}
          </Link>
        </span>
        <span className="flex min-w-0 items-center gap-x-2 text-[13px] leading-5 text-ink-2">
          <NoteKindBadge kind={note.kind} failureClass={note.failure_class} explained={false} className="peer relative z-[1] shrink-0 flex-nowrap" />
          {explanation ? <NoteKindExplanation id={explanationId}>{explanation}</NoteKindExplanation> : null}
          {note.preview ? <span data-note-preview className="min-w-0 truncate">{note.preview}</span> : null}
        </span>
      </span>
      <span className="hidden truncate text-[13px] text-ink-2 sm:block">{authorName}</span>
      <NoteStamp
        kind="created"
        at={note.created_at}
        className="relative z-[1] hidden text-right text-[13px] whitespace-nowrap text-ink-2 tabular-nums md:block"
      />
      <NoteStamp
        kind="updated"
        at={note.updated_at}
        className="relative z-[1] text-[13px] whitespace-nowrap text-ink-2 tabular-nums sm:text-right"
      />
    </div>
  );
}
