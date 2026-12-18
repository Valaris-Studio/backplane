// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pin, SquareKanban, Terminal } from "lucide-react";
import { EntityLink } from "@/components/shared/EntityLink";
import { StatusLabel, type LampKind } from "@/components/signal";
import { useBoard } from "@/features/kanban/api/use-boards";
import { NoteStamp } from "./NoteStamp";
import { LinkedSessionsJump } from "@/features/sessions/components/LinkedSessionsSection";
import type { Note, NoteFinding } from "@/types/note";
import { NoteCardLinkControl } from "./NoteCardLinkControl";
import { NoteKindBadge } from "./NoteKindBadge";
import { NotePublicationRevision } from "./NotePublicationRevision";

// Only a blocking finding is a failure; the rest are read in ink, by shape and word.
const FINDING_LAMP: Record<NoteFinding["severity"], LampKind> = {
  BLOCKING: "failure",
  SHOULD_FIX: "review",
  SUGGESTION: "idle",
};

const MARGIN_LINK =
  "inline-flex min-h-[44px] items-center gap-2.5 rounded-sm text-small text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-[32px]";

function Separator() {
  return (
    <span aria-hidden="true" className="text-muted-foreground">
      ·
    </span>
  );
}

export function NoteOriginLine({ note, pinned }: { note: Pick<Note, "board_id" | "kind" | "failure_class">; pinned: boolean }) {
  const { t } = useTranslation();
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5 text-ink-2">
      <span>{t(note.board_id ? "notes.reading.boardNote" : "notes.reading.workspaceNote")}</span>
      <NoteKindBadge kind={note.kind} failureClass={note.failure_class} separated />
      {pinned ? (
        <>
          <Separator />
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <Pin aria-hidden="true" className="size-3.5" />
            {t("notes.reading.pinned")}
          </span>
        </>
      ) : null}
    </p>
  );
}

export function NoteSignature({ note, authorName }: { note: Note; authorName: string }) {
  const { t } = useTranslation();
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
      <span>{t("notes.meta.author", { name: authorName })}</span>
      <Separator />
      <NoteStamp kind="created" at={note.created_at} />
      <Separator />
      <NoteStamp kind="updated" at={note.updated_at} />
    </p>
  );
}

export function NoteFindings({ findings }: { findings: Note["findings"] }) {
  const { t } = useTranslation();
  const headingId = useId();
  if (!findings?.length) return null;
  return (
    <section aria-labelledby={headingId} className="mt-8">
      <h3 id={headingId} className="font-display text-[15px] leading-5 font-semibold text-foreground">
        {t("notes.findings.title")}
      </h3>
      <ul role="list" className="mt-2 border-t border-control">
        {findings.map((finding, index) => (
          <li key={index} className="grid gap-x-4 gap-y-1 border-b border-border py-2.5 text-body sm:grid-cols-[8.5rem_minmax(0,1fr)]">
            <StatusLabel kind={FINDING_LAMP[finding.severity] ?? "idle"} className="text-[13px]">
              {t(`notes.findings.severity.${finding.severity}`)}
            </StatusLabel>
            <span className="min-w-0 text-foreground">
              {finding.message}
              {finding.file ? (
                <span className="mt-0.5 block font-data text-[12.5px] break-all text-ink-2">
                  {finding.file}
                  {finding.function ? ` · ${finding.function}` : ""}
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function LinkRow({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px] leading-5 text-ink-2">
      <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center text-ink-2 [&_svg]:size-4">
        {icon}
      </span>
      {children}
    </li>
  );
}

interface NoteLinksProps {
  note: Note;
  slug: string;
  // Present where the sheet also renders the note's Your sessions section.
  onJumpToSessions?: () => void;
  /** The workspace roster answered 401/403/404: the private publication check is withdrawn. */
  destinationAccessLost?: boolean;
}

// The card it answers to, the execution that wrote it, the sessions that touched it,
// and the published copy it was checked against: the note's links, in the margin.
export function NoteLinks({ note, slug, onJumpToSessions, destinationAccessLost = false }: NoteLinksProps) {
  const { t } = useTranslation();
  // The note stores only card_id; the board detail (columns → cards, one
  // cached fetch) resolves it to a human title. Disabled when there's no card
  // link: passing "" keeps the hook order stable while skipping the query.
  const { data: board } = useBoard(slug, note.card_id ? (note.board_id ?? "") : "");
  const linkedCard = note.card_id
    ? board?.columns.flatMap((c) => c.cards).find((c) => c.id === note.card_id)
    : undefined;

  return (
    <ul role="list" className="grid gap-1">
      {note.card_id || note.board_id ? (
        <LinkRow icon={<SquareKanban />}>
          {note.card_id ? (
            <EntityLink type="card" id={note.card_id} boardId={note.board_id ?? undefined} slug={slug} className={MARGIN_LINK}>
              {linkedCard?.title ?? <span className="font-data text-[12.5px]">{note.card_id.slice(0, 8)}</span>}
            </EntityLink>
          ) : null}
          <NoteCardLinkControl note={note} slug={slug} />
        </LinkRow>
      ) : null}
      {note.source_execution_id ? (
        <LinkRow icon={<Terminal />}>
          <EntityLink type="execution" id={note.source_execution_id} slug={slug} className={MARGIN_LINK}>
            {t("notes.meta.sourceExecution")}
          </EntityLink>
        </LinkRow>
      ) : null}
      {onJumpToSessions ? (
        <li className="min-w-0">
          <LinkedSessionsJump kind="note" onJump={onJumpToSessions} />
        </li>
      ) : null}
      {!destinationAccessLost ? (
        <li className="min-w-0 empty:hidden">
          <NotePublicationRevision note={note} slug={slug} />
        </li>
      ) : null}
    </ul>
  );
}
