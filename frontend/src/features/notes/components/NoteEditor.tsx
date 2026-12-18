// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { RequestDecision } from "@/features/resolution/DecisionRequest";
import { CompletionContextWarning } from "@/features/kanban/components/CompletionContextWarning";

import { useCallback, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { noteKeys } from "@/lib/query-keys";
import { isApiError } from "@/lib/api-error";
import { useMembers } from "@/features/members/api/use-members";
import { isNewerNote } from "../utils/note-version";
import { isBlankNoteBody } from "../utils/note-body";
import { DEFAULT_NOTE_VIEW_MODE, type NoteViewMode } from "../lib/note-view-mode";
import { useNavigationGuard } from "@/providers/NavigationGuardProvider";
import { useOpenItemTitle } from "@/features/goto/use-document-title";
import { BookOpen, Check, Download, Hash, Info, Link2, PencilLine, Pin, PinOff, Trash2 } from "lucide-react";
import { useDeleteNote, useUpdateNote } from "../api/use-notes";
import { downloadNoteMarkdown } from "../utils/noteToMarkdown";
import { buildNoteLink, REVISION_SEARCH_PARAM } from "../utils/note-link";
import { NoteFindings, NoteLinks, NoteOriginLine, NoteSignature } from "./NoteEditorMeta";
import { NoteHistory } from "./NoteHistory";
import { NoteOutlineMenu, NoteOutlineNav, OUTLINE_MIN_HEADINGS, useNoteOutline } from "./NoteOutline";
import { EditorSheet } from "@/components/ui/editor-sheet";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import { TitleInput } from "@/components/ui/title-input";
import { RichTextEditor } from "@/components/shared/RichTextEditor";
import { RichTextRenderer } from "@/components/shared/RichTextRenderer";
import { Prose, ReadingPage } from "@/components/signal";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { UnsavedChangesPrompt } from "@/components/ui/unsaved-changes-prompt";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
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
  /** How the note opens: for reading (the default), or straight into the editor. */
  initialMode?: NoteViewMode;
  /**
   * The body request failed: "missing" (404/403: gone or no longer readable) or
   * "failed" (anything else). Shown instead of the body, with a way out.
   */
  bodyFailure?: NoteBodyFailure | null;
  onRetryBody?: () => void;
}

export type NoteBodyFailure = "missing" | "failed";

function BodyFailure({ failure, onRetry, onClose }: { failure: NoteBodyFailure; onRetry?: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const close = (
    <Button type="button" variant="outline" onClick={onClose}>
      {t("common.close")}
    </Button>
  );
  if (failure === "failed" && onRetry) {
    return (
      <EmptyState
        variant="error"
        className="py-0"
        title={t("notes.reading.bodyLoadFailedTitle")}
        description={t("notes.reading.bodyLoadFailed")}
        onRetry={onRetry}
      />
    );
  }
  // No access is not an error: a heading, why, and the way back. It can replace an open
  // note, so it is spoken as a status.
  return (
    <div role="status">
      <EmptyState
        className="py-0"
        title={t("notes.reading.bodyMissingTitle")}
        description={t("notes.reading.bodyMissing")}
        action={close}
      />
    </div>
  );
}

// Let the paper take the remaining width as the sheet is resized. Keep the
// gap stable when ReadingPage would normally widen it and shrink the paper.
// The top margin clears the close button without offsetting the sticky toolbar.
const NOTE_LAYOUT =
  "mt-[36px] grid-cols-1 @min-[880px]/reading:grid-cols-[minmax(0,1fr)_min(25%,300px)] @min-[1064px]/reading:gap-x-[40px]";

// The shared prose measure is unlayered, so only these note bodies override it.
const NOTE_PROSE = "[&_.tiptap_:is(p,ul,ol,blockquote)]:max-w-none!";

// The Edit switch takes focus when a note opens; the product's plain focus outline reads as
// "you are here", where the button's ring and offset read heavy on paper. outline-solid
// replaces the button's own outline-none: a 2px width under a none style draws nothing.
const PLAIN_FOCUS_RING =
  "focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// The first editable surface of the body: the editor's own field (a textarea when tests stub it).
const EDITABLE_BODY = '[contenteditable="true"], textarea';

const TITLE_TYPE = "font-display text-[26px] leading-8 font-semibold tracking-[-0.015em] sm:text-[32px] sm:leading-[38px]";

const MARGIN_ACTION =
  "h-auto min-h-[44px] justify-start gap-2.5 px-0 text-[13.5px] leading-5 font-medium [&_svg]:text-ink-2 sm:min-h-[32px]";

function MarginGroup({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="grid content-start gap-1.5">
      <h3 id={headingId} className="text-[12.5px] leading-5 font-bold text-ink-2">
        {title}
      </h3>
      {children}
    </section>
  );
}

function MarginAction({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button type="button" variant="link" className={cn(MARGIN_ACTION, "justify-self-start", className)} {...props} />;
}

function ReadingBody({
  content,
  loading,
  onStartWriting,
}: {
  content: string;
  loading: boolean;
  onStartWriting: () => void;
}) {
  const { t } = useTranslation();
  if (loading) {
    return (
      <SkeletonRegion label={t("notes.reading.loadingBody")} className="grid gap-3">
        <Skeleton className="h-4 w-[92%]" />
        <Skeleton className="h-4 w-[86%]" />
        <Skeleton className="h-4 w-[64%]" />
      </SkeletonRegion>
    );
  }
  if (isBlankNoteBody(content)) {
    return (
      <div className="grid justify-items-start gap-3">
        <p className="font-prose text-[17px] leading-7 text-ink-2">{t("notes.reading.emptyBody")}</p>
        <Button type="button" variant="outline" size="sm" onClick={onStartWriting}>
          <PencilLine aria-hidden="true" />
          {t("notes.reading.startWriting")}
        </Button>
      </div>
    );
  }
  // Keyed on the body: the renderer reads `content` once, so a refreshed body remounts it.
  return (
    <Prose className={NOTE_PROSE}>
      <RichTextRenderer key={content} content={content} ariaLabel={t("notes.reading.bodyLabel")} />
    </Prose>
  );
}

export function NoteEditor({
  note,
  slug,
  boardId,
  isFrozen,
  open,
  onOpenChange,
  isBodyAuthoritative = true,
  initialMode = DEFAULT_NOTE_VIEW_MODE,
  bodyFailure = null,
  onRetryBody,
}: NoteEditorProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const queryClient = useQueryClient();
  // The browser tab names what is open (F21).
  useOpenItemTitle(open ? note.title : undefined);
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
  const [mode, setMode] = useState<NoteViewMode>(initialMode);
  const [idCopied, setIdCopied] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const approvedClose = useRef(false);
  const modeSwitchRef = useRef<HTMLButtonElement>(null);
  const editorBodyRef = useRef<HTMLDivElement>(null);
  const [marginBeside, setMarginBeside] = useState(false);
  const [decisionControls, setDecisionControls] = useState<HTMLDivElement | null>(null);
  // ReadingPage decides from its own width whether the margin sits beside the paper or
  // stacks under it; read the outcome from the laid-out boxes instead of copying its breakpoint.
  const observeReadingLayout = useCallback((root: HTMLDivElement | null) => {
    if (!root) return;
    const measure = () => {
      const article = root.querySelector("article");
      const aside = root.querySelector("aside");
      if (!article || !aside) return;
      setMarginBeside(aside.getBoundingClientRect().top < article.getBoundingClientRect().bottom - 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  // Set when the person switches modes, so focus follows the control that replaced the one they pressed.
  const modeFocusPending = useRef(false);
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
  // One roster read for the whole sheet: every useMembers caller also subscribes to member
  // events, and each subscription refetches on its own.
  const { data: members, error: membersError } = useMembers(slug);
  const author = members?.find((m) => m.user_id === note.created_by);
  const authorName = author ? author.name || author.email : t("collection.unknownAuthor");
  const destinationAccessLost = isApiError(membersError) && [401, 403, 404].includes(membersError.status);
  const reading = mode === "read";
  const [readingBody, setReadingBody] = useState<HTMLDivElement | null>(null);
  const outline = useNoteOutline(reading ? readingBody : null);
  const hasOutline = reading && outline.length >= OUTLINE_MIN_HEADINGS;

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

    const opensAnotherNote = !previous.open || previous.note.id !== source.id || previous.slug !== slug;
    if (opensAnotherNote) setMode(initialMode);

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
    if (opensAnotherNote || (!previous.isBodyAuthoritative && isBodyAuthoritative) || (wasClean && !editedAfterSubmit)) {
      resetDraft();
    } else {
      setPinned(source.pinned);
    }
  }, [source, slug, open, isBodyAuthoritative, initialMode, title, content, resetDraft]);

  useEffect(() => {
    if (!modeFocusPending.current) return;
    if (reading) {
      modeFocusPending.current = false;
      modeSwitchRef.current?.focus({ preventScroll: true });
      return;
    }
    // The editor is lazy and mounts its field a commit or more after the mode flips.
    const body = editorBodyRef.current;
    if (!body) return;
    const focusBody = () => {
      const field = body.querySelector<TiptapEditorHTMLElement>(EDITABLE_BODY);
      if (!field) return false;
      modeFocusPending.current = false;
      // Never take focus back from wherever the person went while the editor loaded.
      const active = document.activeElement;
      if (active && active !== document.body && active !== modeSwitchRef.current) return true;
      // Through the editor, so its own selection (the start) is kept without a scroll jump.
      if (field.editor) field.editor.commands.focus("start", { scrollIntoView: false });
      else field.focus({ preventScroll: true });
      return true;
    };
    if (focusBody()) return;
    const observer = new MutationObserver(() => {
      if (focusBody()) observer.disconnect();
    });
    observer.observe(body, { childList: true, subtree: true, attributes: true, attributeFilter: ["contenteditable"] });
    return () => observer.disconnect();
  }, [reading]);

  function switchMode(next: NoteViewMode) {
    modeFocusPending.current = true;
    setMode(next);
  }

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

  // Leaving the editor for the reading view asks the same question as closing the sheet.
  const readingGuard = useUnsavedChangesGuard({
    isDirty,
    onClose: () => switchMode("read"),
    onSave: () => {
      void saveDraft(false).then((settled) => {
        if (settled) switchMode("read");
      });
    },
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
      onSuccess: () => {
        setConfirmDeleteOpen(false);
        onOpenChange(false);
      },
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

  // One switch, at the top of the paper and first in the sheet's order: in view on open at
  // every width, the first control a keyboard reaches, and where Back to reading returns focus.
  const modeSwitch = reading ? (
    <Button ref={modeSwitchRef} type="button" size="sm" className={cn("shrink-0 max-sm:min-h-[44px]", PLAIN_FOCUS_RING)} onClick={() => switchMode("edit")}>
      <PencilLine aria-hidden="true" />
      {t("notes.reading.edit")}
    </Button>
  ) : (
    <Button ref={modeSwitchRef} type="button" variant="outline" size="sm" className="shrink-0 max-sm:min-h-[44px]" onClick={readingGuard.requestClose}>
      <BookOpen aria-hidden="true" />
      {t("notes.reading.finishEditing")}
    </Button>
  );

  // Rendered once: in the margin while it sits beside the paper, otherwise in the sheet's
  // pinned footer, so no action ever waits below the whole body.
  const supportsDecision = !!note.board_id || (note.board_id === null && note.card_id === null);
  const noteActions = (
    <>
        {supportsDecision && (
          <div className="justify-self-start" ref={setDecisionControls} />
        )}
        <div className="flex items-center gap-1">
          <MarginAction disabled={updateNote.isPending} onClick={handleTogglePin}>
            {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
            {pinned ? t("notes.unpin") : t("notes.pin")}
          </MarginAction>
          <RichTooltip i18nKey="workspace.notes.pin" side="top">
            <span
              aria-label={t("notes.pinHelp")}
              className="inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
            >
              <Info className="size-3.5" />
            </span>
          </RichTooltip>
        </div>
        <MarginAction onClick={copyNoteLink}>
          {linkCopied ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
          {linkCopied ? t("notes.actions.linkCopied") : t("notes.actions.copyLink")}
        </MarginAction>
        <MarginAction onClick={copyNoteId}>
          {idCopied ? <Check aria-hidden="true" /> : <Hash aria-hidden="true" />}
          {idCopied ? t("notes.actions.idCopied") : t("notes.actions.copyId")}
        </MarginAction>
        <NoteHistory note={note} slug={slug} />
        <MarginAction
          onClick={handleExport}
          // Same gate as Save: the list carries no body, so exporting
          // before the fetch lands would write an empty .md.
          disabled={!isBodyAuthoritative}
          data-testid="export-note-md"
        >
          <Download aria-hidden="true" />
          {t("common.export")}
        </MarginAction>
        {/* Apart from the benign actions, so a slip from Export never lands on it. */}
        <div
          data-destructive-actions
          className={marginBeside ? "mt-1 border-t border-border pt-2" : "flex items-center border-l border-border pl-4 sm:ml-auto"}
        >
          <MarginAction onClick={() => setConfirmDeleteOpen(true)} className="text-failure [&_svg]:text-failure">
            <Trash2 aria-hidden="true" />
            {t("common.delete")}
          </MarginAction>
        </div>
    </>
  );

  const margin = (
    <>
      {marginBeside && hasOutline ? (
        <MarginGroup title={t("notes.reading.outline")}>
          <NoteOutlineNav headings={outline} />
        </MarginGroup>
      ) : null}
      {marginBeside ? <MarginGroup title={t("notes.reading.actions")}>{noteActions}</MarginGroup> : null}
      <MarginGroup title={t("notes.reading.links")}>
        <NoteLinks note={note} slug={slug} onJumpToSessions={sessionsJump.jump} destinationAccessLost={destinationAccessLost} />
      </MarginGroup>
    </>
  );

  return (
    <>
    <EditorSheet
      open={open}
      onOpenChange={guard.handleOpenChange}
      // The bar, breadcrumbs, notifications and account stay visible and usable over a note.
      belowTopBar
      a11yTitle={reading ? `${t("notes.reading.sheetLabel")} ${title || source.title}` : t("notes.editTitle")}
      // The paper starts below the sheet's corner close (X) rather than under it.
      bodyClassName="@container pt-0"
      // Long-form prose with its margin: the default fits a reading measure plus
      // the facts column; the floor still fits the editor toolbar unwrapped.
      // The resize width is the sole width source (an `!w-*` class would outrank it).
      resizable
      resizeStorageKey="note-editor"
      defaultWidth={1024}
      minWidth={512}
      maxWidth={1440}
      resizeHandleLabel={t("common.resizePanel")}
      footer={reading && marginBeside ? undefined : (
        <div className="grid gap-2">
          {marginBeside ? null : (
            <div role="group" aria-label={t("notes.reading.actions")} className="flex flex-wrap items-center gap-x-4 gap-y-0">
              {hasOutline ? <NoteOutlineMenu headings={outline} /> : null}
              {noteActions}
            </div>
          )}
          {reading ? null : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {updateNote.isError && <p role="alert" className="mr-auto text-body text-failure">{t("notes.saveFailed")}</p>}
              <Button size="sm" variant="ghost" className="px-2 max-sm:min-h-[44px]" onClick={() => { void saveDraft(true); }} disabled={saveDisabled}>
                {t("notes.saveAndClose")}
              </Button>
              <Button className="max-sm:min-h-[44px]" onClick={() => { void saveDraft(false); }} disabled={saveDisabled}>
                {updateNote.isPending ? t("common.saving") : t("common.save")}
              </Button>
            </div>
          )}
        </div>
      )}
    >
      {open && supportsDecision && decisionControls && (
        <RequestDecision
          controlsContainer={decisionControls}
          source={{ slug, board: note.board_id, kind: "note", id: note.id, title: note.title }}
          verifySourceBoard={!!note.board_id && (!boardId || isFrozen === undefined)}
          disabled={!isBodyAuthoritative || isDirty || updateNote.isPending || (!!boardId && isFrozen)}
        />
      )}
      <div ref={observeReadingLayout}>
      <ReadingPage margin={margin} marginLabel={t("notes.reading.marginLabel")} className={NOTE_LAYOUT}>
        {/* Reversed so the switch comes first in focus order and still sits on the right. */}
        <div className="flex flex-row-reverse items-start justify-between gap-4">
          {modeSwitch}
          <NoteOriginLine note={note} pinned={pinned} />
        </div>
        {reading ? (
          <h2 className={cn(TITLE_TYPE, "mt-3.5 text-balance break-words text-foreground")}>
            {title || source.title}
          </h2>
        ) : (
          <TitleInput
            value={title}
            onChange={(e) => {
              editVersion.current = { ...editVersion.current, title: editVersion.current.title + 1 };
              setTitle(e.target.value);
            }}
            placeholder={t("notes.titlePlaceholder")}
            aria-label={t("cards.titleLabel")}
            className={cn(TITLE_TYPE, "mt-3.5 border-b border-control pb-1.5")}
          />
        )}
        <NoteSignature note={note} authorName={authorName} />
        <NoteFindings findings={note.findings} />
        <div className="mt-8 grid grid-cols-1 gap-6">
          <CompletionContextWarning slug={slug} sourceKind="note" sourceId={note.id} enabled={open} />
          {bodyFailure && !isBodyAuthoritative ? (
            <BodyFailure failure={bodyFailure} onRetry={onRetryBody} onClose={() => guard.handleOpenChange(false)} />
          ) : reading ? (
            <div ref={setReadingBody}>
              <ReadingBody content={content} loading={!isBodyAuthoritative} onStartWriting={() => switchMode("edit")} />
            </div>
          ) : (
            // Mounts on the provisional body and re-seeds when the fetched one
            // lands — RichTextEditor syncs external `content` changes. Save stays
            // shut until then, so the provisional copy can never be written back.
            <Prose ref={editorBodyRef} className={NOTE_PROSE}>
              <RichTextEditor
                content={content}
                onChange={(value) => {
                  editVersion.current = { ...editVersion.current, content: editVersion.current.content + 1 };
                  setContent(value);
                }}
                placeholder={t("notes.contentPlaceholder")}
                ariaLabel={t("notes.reading.bodyLabel")}
                workspaceSlug={slug}
                className="min-h-[320px] rounded-[var(--radius-cap)] border-control bg-transparent"
                toolbarClassName="bg-paper"
              />
            </Prose>
          )}
        </div>
        <NoteSessionsSection slug={slug} noteId={note.id} boardId={note.board_id} jumpRequest={sessionsJump.request} />
      </ReadingPage>
      </div>
    </EditorSheet>
    <ConfirmDialog
      open={confirmDeleteOpen}
      onOpenChange={setConfirmDeleteOpen}
      title={t("notes.delete.confirmTitle")}
      description={t("notes.delete.confirmBody", { title: source.title })}
      confirmLabel={t("notes.delete.confirm")}
      pending={deleteNote.isPending}
      onConfirm={handleDelete}
    />
    <UnsavedChangesPrompt
      open={guard.guardOpen}
      canSave={guard.canSave}
      onSave={guard.saveAndClose}
      onDiscard={guard.closeAnyway}
      onKeepEditing={guard.dismissGuard}
    />
    <UnsavedChangesPrompt
      open={readingGuard.guardOpen}
      canSave={readingGuard.canSave}
      onSave={readingGuard.saveAndClose}
      onDiscard={readingGuard.closeAnyway}
      onKeepEditing={readingGuard.dismissGuard}
    />
    </>
  );
}
