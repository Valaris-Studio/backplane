// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useBoard } from "@/features/kanban/api/use-boards";
import { RequestDecision } from "@/features/resolution/DecisionRequest";
import { CompletionContextWarning } from "@/features/kanban/components/CompletionContextWarning";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { noteKeys } from "@/lib/query-keys";
import { isNewerNote } from "../utils/note-version";
import { useNavigationGuard } from "@/providers/NavigationGuardProvider";
import { Check, Download, Hash, Info, Link2, Pin, PinOff, Trash2 } from "lucide-react";
import { useDeleteNote, useUpdateNote } from "../api/use-notes";
import { downloadNoteMarkdown } from "../utils/noteToMarkdown";
import { buildNoteLink, REVISION_SEARCH_PARAM } from "../utils/note-link";
import { NoteEditorMeta } from "./NoteEditorMeta";
import { EditorSheet } from "@/components/ui/editor-sheet";
import { Button } from "@/components/ui/button";
import { TitleInput } from "@/components/ui/title-input";
import { RichTextEditor } from "@/components/shared/RichTextEditor";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { UnsavedChangesPrompt } from "@/components/ui/unsaved-changes-prompt";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { copyTextToClipboard } from "@/lib/clipboard";
import type { Note } from "@/types/note";
import { NoteSessionsSection, useLinkedSessionsJump } from "@/features/sessions/components/LinkedSessionsSection";

interface NoteEditorProps {
  /** Must carry the note's FULL body — see `isBodyAuthoritative`. */
  note: Note;
  slug: string;
  boardId?: string;
  isFrozen?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * False while `note.content` may be a trimmed browse payload rather than the
   * stored body. Saving then would write the trimmed copy over the real note,
   * so writes stay shut until the caller supplies the fetched note. Defaults
   * true for callers that already hold the note in full.
   */
  isBodyAuthoritative?: boolean;
}

export function NoteEditor({
  note,
  slug,
  boardId,
  isFrozen,
  open,
  onOpenChange,
  isBodyAuthoritative = true,
}: NoteEditorProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  // `note` is the LIST object — fine for the metadata strip, but its `content`
  // is a browse payload we must not edit or save back. The body comes from the
  // single-note GET; while that is in flight the draft is provisional, so every
  // write stays shut (a save then would persist the list copy over the real
  // body). A FAILED fetch is not gated the same way: the query is disabled
  // after it settles, and trapping the sheet on a transient 500 would be worse
  // than the stale-copy risk it guards.
  const source = note;
  const [title, setTitle] = useState(source.title);
  const [content, setContent] = useState(source.content);
  const [pinned, setPinned] = useState(source.pinned);
  const [idCopied, setIdCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const approvedClose = useRef(false);
  const editVersion = useRef({ title: 0, content: 0 });
  const saveAttempt = useRef<{ version: typeof editVersion.current; pending: boolean; receipt?: Note } | null>(null);
  const previousSource = useRef<{
    note: Note;
    slug: string;
    open: boolean;
    isBodyAuthoritative: boolean;
  }>({ note: source, slug, open, isBodyAuthoritative });
  const updateNote = useUpdateNote(slug, boardId);
  const deleteNote = useDeleteNote(slug, boardId);
  const sessionsJump = useLinkedSessionsJump();

  const resetDraft = useCallback(() => {
    setTitle(source.title);
    setContent(source.content);
    setPinned(source.pinned);
  }, [source]);

  useEffect(() => {
    const previous = previousSource.current;
    previousSource.current = { note: source, slug, open, isBodyAuthoritative };
    if (previous.note.id !== source.id || previous.slug !== slug || previous.open !== open) {
      saveAttempt.current = null;
    }
    if (!open || (previous.note === source && previous.slug === slug &&
        previous.open === open && previous.isBodyAuthoritative === isBodyAuthoritative)) return;

    // A detail refetch can change pin metadata while this draft is unsaved.
    // Compare with the prior saved copy before deciding to adopt the new one.
    const wasClean = title.trim() === previous.note.title && content === previous.note.content;
    // A newer edit may deliberately match the old saved value while a write settles.
    const attempt = saveAttempt.current;
    const editedAfterSubmit = attempt && attempt.version !== editVersion.current;
    if (attempt?.receipt && (source.title === attempt.receipt.title && source.content === attempt.receipt.content ||
        isNewerNote(source, attempt.receipt))) {
      saveAttempt.current = null;
    }
    if (!previous.open || previous.note.id !== source.id ||
        previous.slug !== slug || (!previous.isBodyAuthoritative && isBodyAuthoritative) || (wasClean && !editedAfterSubmit)) {
      resetDraft();
    } else {
      setPinned(source.pinned);
    }
  }, [source, slug, open, isBodyAuthoritative, title, content, resetDraft]);

  // Save only activates when title/content diverge from the persisted note —
  // pin saves through its own immediate mutation, so it's excluded (mirrors
  // CardDetailSheet's dirty gate). The content compare is safe because the
  // editor's onChange only fires on real edits, never on mount.
  const isDirty = title.trim() !== source.title || content !== source.content;
  const saveDisabled =
    updateNote.isPending || !title.trim() || !isDirty || !isBodyAuthoritative;

  function closeApproved() {
    // A successful save or the modal's Discard already authorized this close.
    // Its URL update can run before React commits the cleared dirty state.
    approvedClose.current = true;
    onOpenChange(false);
    queueMicrotask(() => { approvedClose.current = false; });
  }

  function saveDraft(closeAfterSave: boolean): Promise<boolean> {
    if (saveDisabled || saveAttempt.current?.pending) return Promise.resolve(false);
    const attempt = { version: editVersion.current, pending: true };
    saveAttempt.current = attempt;
    return new Promise((resolve) => {
      updateNote.mutate(
        { noteId: note.id, title: title.trim(), content },
        {
          onSuccess: (saved) => {
            if (saveAttempt.current !== attempt) { resolve(false); return; }
            saveAttempt.current = { ...attempt, pending: false, receipt: saved };
            const unchanged = attempt.version === editVersion.current;
            const currentDetail = queryClient.getQueryData<Note>(noteKeys.detail(slug, note.id));
            const latest = currentDetail && isNewerNote(currentDetail, saved) ? currentDetail : saved;
            if (attempt.version.title === editVersion.current.title) setTitle(latest.title);
            if (attempt.version.content === editVersion.current.content) setContent(latest.content);
            if (unchanged && closeAfterSave) closeApproved();
            resolve(unchanged);
          },
          onError: () => {
            if (saveAttempt.current === attempt) saveAttempt.current = null;
            resolve(false);
          },
        },
      );
    });
  }

  useNavigationGuard({
    isDirty: open && isDirty,
    canSave: !saveDisabled,
    save: () => saveDraft(false),
    discard: resetDraft,
    leavesScope: (next) => !approvedClose.current && (
      next.pathname !== location.pathname ||
      new URLSearchParams(next.search).has(REVISION_SEARCH_PARAM) ||
      new URLSearchParams(next.search).get("note") !== new URLSearchParams(location.search).get("note")
    ),
  });

  const guard = useUnsavedChangesGuard({
    isDirty,
    onClose: closeApproved,
    onSave: () => { void saveDraft(true); },
    canSave: !saveDisabled,
    onDiscard: resetDraft,
  });

  // Track accepted pin changes before the detail refetch arrives.
  function handleTogglePin() {
    const next = !pinned;
    updateNote.mutate(
      { noteId: note.id, pinned: next },
      { onSuccess: () => setPinned(next) },
    );
  }

  function handleDelete() {
    deleteNote.mutate(note.id, {
      onSuccess: () => onOpenChange(false),
    });
  }

  // Export the in-progress edits, not the last-saved server copy, so the .md
  // reflects exactly what the operator sees in the sheet. Gated on the body
  // having actually arrived — see the button's `disabled`.
  function handleExport() {
    downloadNoteMarkdown({ ...source, title, content });
  }

  function copyNoteId() {
    void copyTextToClipboard(note.id).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setIdCopied(true);
      window.setTimeout(() => setIdCopied(false), 1500);
    });
  }

  // note.board_id null means workspace-scoped — never hardcode one home.
  function copyNoteLink() {
    const url = `${window.location.origin}${buildNoteLink({
      slug,
      boardId: note.board_id ?? undefined,
      noteId: note.id,
    })}`;
    void copyTextToClipboard(url).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1500);
    });
  }

  return (
    <>
    <EditorSheet
      open={open}
      onOpenChange={guard.handleOpenChange}
      a11yTitle={t("notes.editTitle")}
      bodyClassName="pt-3"
      // Long-form prose: the widest ceiling of any panel, and a floor that
      // still fits the toolbar without wrapping. 896px (56rem) is the sole
      // width source now — the old `!w-*` widthClassName outranked the inline
      // resize width in the cascade and froze the panel at that exact size.
      resizable
      resizeStorageKey="note-editor"
      defaultWidth={896}
      minWidth={512}
      maxWidth={1440}
      resizeHandleLabel={t("common.resizePanel")}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          {updateNote.isError && <p role="alert" className="basis-full text-sm text-destructive">{t("notes.saveFailed")}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {(note.board_id || (note.board_id === null && note.card_id === null)) && (
              <NoteDecision
                key={note.id}
                note={note}
                slug={slug}
                boardFrozen={boardId ? isFrozen : undefined}
                disabled={!isBodyAuthoritative || isDirty || updateNote.isPending}
              />
            )}
            <Button variant="outline" size="sm" disabled={updateNote.isPending} onClick={handleTogglePin}>
              {pinned ? (
                <PinOff className="h-4 w-4" />
              ) : (
                <Pin className="h-4 w-4" />
              )}
              {pinned ? t("notes.unpin") : t("notes.pin")}
            </Button>
            <RichTooltip i18nKey="workspace.notes.pin" side="top">
              <span
                aria-label={t("notes.pinHelp")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
              >
                <Info className="h-3.5 w-3.5" />
              </span>
            </RichTooltip>
            <Button
              variant="outline"
              size="sm"
              onClick={handleDelete}
              className="text-destructive hover:text-destructive"
            >
              <Trash2 className="h-4 w-4" />
              {t("common.delete")}
            </Button>
            <Button variant="outline" size="sm" onClick={copyNoteId}>
              {idCopied ? (
                <Check className="h-4 w-4 text-[color:var(--color-success)]" />
              ) : (
                <Hash className="h-4 w-4" />
              )}
              {idCopied ? t("notes.actions.idCopied") : t("notes.actions.copyId")}
            </Button>
            <Button variant="outline" size="sm" onClick={copyNoteLink}>
              {linkCopied ? (
                <Check className="h-4 w-4 text-[color:var(--color-success)]" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
              {linkCopied ? t("notes.actions.linkCopied") : t("notes.actions.copyLink")}
            </Button>
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              // Same gate as Save: the list carries no body, so exporting
              // before the fetch lands would write an empty .md.
              disabled={!isBodyAuthoritative}
              data-testid="export-note-md"
            >
              <Download className="h-4 w-4" />
              {t("common.export")}
            </Button>
            <Button size="sm" variant="ghost" className="px-2 max-sm:min-h-[44px]" onClick={() => { void saveDraft(true); }} disabled={saveDisabled}>
              {t("notes.saveAndClose")}
            </Button>
            <Button className="max-sm:min-h-[44px]" onClick={() => { void saveDraft(false); }} disabled={saveDisabled}>
              {updateNote.isPending ? t("common.saving") : t("common.save")}
            </Button>
          </div>
        </div>
      }
    >
      {/* No field labels: title and content are self-explanatory — the
          placeholders carry the hint, aria-label keeps the input named. pr-9
          keeps the title row clear of the close (X) so the body can start
          nearly at the sheet top (bodyClassName pt-3). */}
      <div className="space-y-2 pr-9">
        <TitleInput
          value={title}
          onChange={(e) => {
            editVersion.current = { ...editVersion.current, title: editVersion.current.title + 1 };
            setTitle(e.target.value);
          }}
          placeholder={t("notes.titlePlaceholder")}
          aria-label={t("cards.titleLabel")}
        />
        <NoteEditorMeta note={note} slug={slug} onJumpToSessions={sessionsJump.jump} />
      </div>
      {/* Mounts on the provisional body and re-seeds when the fetched one
          lands — RichTextEditor syncs external `content` changes. Save stays
          shut until then, so the provisional copy can never be written back. */}
      <CompletionContextWarning slug={slug} sourceKind="note" sourceId={note.id} enabled={open} />
      <RichTextEditor
        content={content}
        onChange={(value) => {
          editVersion.current = { ...editVersion.current, content: editVersion.current.content + 1 };
          setContent(value);
        }}
        placeholder={t("notes.contentPlaceholder")}
        workspaceSlug={slug}
        className="min-h-[240px]"
      />
      <NoteSessionsSection slug={slug} noteId={note.id} boardId={note.board_id} jumpRequest={sessionsJump.request} />
    </EditorSheet>
    <UnsavedChangesPrompt
      open={guard.guardOpen}
      canSave={guard.canSave}
      onSave={guard.saveAndClose}
      onDiscard={guard.closeAnyway}
      onKeepEditing={guard.dismissGuard}
    />
    </>
  );
}

function NoteDecision({
  note, slug, boardFrozen, disabled,
}: {
  note: Note;
  slug: string;
  boardFrozen?: boolean;
  disabled: boolean;
}) {
  // A board note can also open through the workspace-wide notes reader.
  const lookup = note.board_id && boardFrozen === undefined ? note.board_id : "";
  const board = useBoard(slug, lookup);
  const frozenOrUnavailable = lookup ? !board.isSuccess || board.data?.is_frozen : boardFrozen;
  return (
    <RequestDecision
      source={{ slug, board: note.board_id, kind: "note", id: note.id, title: note.title }}
      disabled={disabled || frozenOrUnavailable}
    />
  );
}
