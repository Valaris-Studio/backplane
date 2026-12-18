// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useBoard } from "@/features/kanban/api/use-boards";
import { useUpdateNote } from "../api/use-notes";
import { isImmutableNoteKind } from "../lib/noteKinds";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import { cn } from "@/lib/utils";
import type { Note } from "@/types/note";

const MARGIN_CONTROL = "h-auto min-h-[44px] px-0 text-[13px] font-medium text-ink-2 sm:min-h-[32px]";

interface NoteCardLinkControlProps {
  note: Note;
  slug: string;
}

/**
 * Link/unlink a board-scoped note to a card: single-select picker over the
 * board's cards (columns → cards from the cached board detail). Renders
 * nothing for workspace notes — card links only exist within a board.
 */
export function NoteCardLinkControl({ note, slug }: NoteCardLinkControlProps) {
  const { t, i18n } = useTranslation();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<unknown>(null);
  const updateNote = useUpdateNote(slug, note.board_id ?? undefined);
  // "" disables the query while keeping hook order stable (NoteEditorMeta idiom).
  const { data: board } = useBoard(slug, note.board_id ?? "");

  // preferDetail: the backend puts the user-actionable copy in `detail` for
  // link validation failures (wrong board, immutable kind).
  const linkErrorMessage =
    linkError === null
      ? null
      : resolveApiErrorMessage(linkError, t, i18n, {
          preferDetail: true,
          fallbackKey: "notes.cardLink.error",
        });

  const candidates = useMemo(() => {
    const cards = board?.columns.flatMap((column) => column.cards) ?? [];
    const lowerQuery = query.trim().toLowerCase();
    return cards
      .filter((card) => !lowerQuery || card.title.toLowerCase().includes(lowerQuery))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [board, query]);

  if (!note.board_id) return null;
  // Immutable kinds (review_verdict): the backend 403s any update, card
  // link/unlink included — render no affordance at all.
  if (isImmutableNoteKind(note.kind)) return null;

  function saveLink(cardId: string | null) {
    setLinkError(null);
    updateNote.mutate(
      { noteId: note.id, card_id: cardId },
      {
        onSuccess: () => setPickerOpen(false),
        onError: setLinkError,
      },
    );
  }

  function handleOpenChange(open: boolean) {
    if (open) {
      setQuery("");
      setSelectedCardId(note.card_id);
      setLinkError(null);
    }
    setPickerOpen(open);
  }

  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {note.card_id ? (
        <>
          <Button
            variant="link"
            size="sm"
            className={MARGIN_CONTROL}
            disabled={updateNote.isPending}
            onClick={() => handleOpenChange(true)}
          >
            {t("notes.cardLink.change")}
          </Button>
          <Button
            variant="link"
            size="sm"
            className={MARGIN_CONTROL}
            disabled={updateNote.isPending}
            onClick={() => saveLink(null)}
          >
            {t("notes.cardLink.unlink")}
          </Button>
        </>
      ) : (
        <Button
          variant="link"
          size="sm"
          className={MARGIN_CONTROL}
          disabled={updateNote.isPending}
          onClick={() => handleOpenChange(true)}
        >
          {t("notes.cardLink.link")}
        </Button>
      )}

      {/* Unlink failures happen with the picker closed — the dialog renders
          its own copy of this message while open. */}
      {linkErrorMessage && !pickerOpen ? (
        <span role="alert" className="basis-full text-[13px] leading-5 text-failure">
          {linkErrorMessage}
        </span>
      ) : null}

      <Dialog open={pickerOpen} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("notes.cardLink.link")}</DialogTitle>
            <DialogDescription>
              {t("notes.cardLink.pickerDescription")}
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder={t("notes.cardLink.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <div className="max-h-72 overflow-y-auto">
            {candidates.length === 0 ? (
              <p className="px-1 py-4 text-body text-muted-foreground">
                {t("notes.cardLink.pickerEmpty")}
              </p>
            ) : (
              <ul role="list" className="grid gap-0.5">
                {candidates.map((card) => {
                  const selected = selectedCardId === card.id;
                  return (
                    <li key={card.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedCardId(card.id)}
                        className={cn(
                          "flex min-h-[44px] w-full items-center gap-2 rounded-[var(--radius-cap)] border border-transparent px-3 text-left transition-colors duration-150 ease-out hover:bg-surface-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                          selected && "border-control bg-surface-1 font-semibold",
                        )}
                        aria-pressed={selected}
                      >
                        <span className="truncate text-body">{card.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {linkErrorMessage ? (
            <p role="alert" className="text-body text-failure">
              {linkErrorMessage}
            </p>
          ) : null}
          <DialogFooter>
            {/* Cancel stays enabled while pending — a slow request must not
                trap the user in the dialog. */}
            <Button variant="outline" onClick={() => setPickerOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => selectedCardId && saveLink(selectedCardId)}
              disabled={updateNote.isPending || !selectedCardId}
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
