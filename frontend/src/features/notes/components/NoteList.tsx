// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useSearchParams } from "react-router-dom";
import { Loader2, Pin, Plus } from "lucide-react";
import { CreateNoteDialog } from "./CreateNoteDialog";
import { NoteCard } from "./NoteCard";
import { NoteEditor, type NoteBodyFailure } from "./NoteEditor";
import { NoteRow } from "./NoteRow";
import {
  useNotesList,
  type NotesDirection,
  type NotesOrderBy,
} from "../api/use-notes-list";
import { useNote } from "../api/use-note-detail";
import { kindsForOrigins, type NoteOrigin } from "../lib/noteKinds";
import { DEFAULT_NOTE_VIEW_MODE } from "../lib/note-view-mode";
import { useMembers } from "@/features/members/api/use-members";
import {
  CollectionLayout,
  CollectionToolbar,
  FilterMultiSelect,
  FilterToggle,
  useCollectionView,
  type FilterOption,
  type SortOption,
} from "@/components/collection";
import { FrozenActionTooltip } from "@/features/kanban/components/FrozenActionTooltip";
import { EmptyState } from "@/components/layout/EmptyState";
import { ExportButton } from "@/components/export/export-button";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { NOTE_SEARCH_PARAM, REVISION_SEARCH_PARAM, buildNoteLink, readRevisionNoteId, readRevisionParam } from "../utils/note-link";
import { LinkedNoteRevision } from "./NoteHistory";
import { isApiError } from "@/lib/api-error";
import type { Note, NoteSummary } from "@/types/note";

interface NoteListProps {
  slug: string;
  boardId?: string;
  /** Board tab only — the workspace notes page has no board to freeze. */
  isFrozen?: boolean;
}

// Matches the toolbar's own input debounce: `q` is a full-collection query, so
// one request per keystroke would stampede the API.
const SEARCH_DEBOUNCE_MS = 250;
// The pause after which a search's count is spoken: the directory's and the boards list's value.
const RESULT_ANNOUNCE_DELAY_MS = 1400;

const ORDER_BY_IDS: NotesOrderBy[] = [
  "updated_at",
  "created_at",
  "title",
  "author",
];

function isOrderBy(value: string): value is NotesOrderBy {
  return (ORDER_BY_IDS as string[]).includes(value);
}

/**
 * The summary's fields minus `preview` — the browse snippet is a display
 * string, never an edit source, so it must not ride along into the editor.
 */
function summaryToShell(summary: NoteSummary): Omit<Note, "content"> {
  return {
    id: summary.id,
    workspace_id: summary.workspace_id,
    board_id: summary.board_id,
    card_id: summary.card_id,
    title: summary.title,
    pinned: summary.pinned,
    kind: summary.kind,
    failure_class: summary.failure_class,
    findings: summary.findings,
    source_execution_id: summary.source_execution_id,
    created_by: summary.created_by,
    created_at: summary.created_at,
    updated_at: summary.updated_at,
  };
}

export function NoteList(props: NoteListProps) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  if (params.has(REVISION_SEARCH_PARAM)) {
    const close = () => setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.delete(NOTE_SEARCH_PARAM);
      next.delete(REVISION_SEARCH_PARAM);
      return next;
    }, { replace: true, state: location.state });
    return <LinkedNoteRevision slug={props.slug} boardId={props.boardId} noteId={readRevisionNoteId(params)}
      revision={readRevisionParam(params)} onClose={close} />;
  }
  return <NotesCollection {...props} />;
}

function NotesCollection({ slug, boardId, isFrozen = false }: NoteListProps) {
  const { t } = useTranslation();
  const { data: members } = useMembers(slug);
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);
  // The clicked row, kept so the sheet can render its title/metadata while the
  // body is still in flight.
  const [selectedSummary, setSelectedSummary] = useState<NoteSummary | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  // A note just created with "Create" (keep writing) opens in the editor; every other note opens for reading.
  const [continueWritingNoteId, setContinueWritingNoteId] = useState<string | null>(null);
  const compact = Boolean(boardId);
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const noteParam = searchParams.get(NOTE_SEARCH_PARAM);
  const previousNoteParam = useRef(noteParam);

  const authorById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members ?? []) {
      map.set(m.user_id, m.name || m.email);
    }
    return map;
  }, [members]);

  const authorName = (id: string) =>
    authorById.get(id) ?? t("collection.unknownAuthor");

  // Sorting and filtering are the SERVER's job now — search has to reach notes
  // on pages that were never loaded. These descriptors exist only so the
  // toolbar keeps rendering the same menu, so their compare/predicate bodies
  // are never called (useCollectionView is fed an empty item list below).
  const sorters = useMemo<SortOption<NoteSummary>[]>(
    () => [
      { id: "updated_at", label: t("notes.sort.updated"), compare: () => 0 },
      { id: "created_at", label: t("notes.sort.created"), compare: () => 0 },
      { id: "title", label: t("notes.sort.title"), compare: () => 0 },
      { id: "author", label: t("notes.sort.author"), compare: () => 0 },
    ],
    [t],
  );

  const filters = useMemo<FilterOption<NoteSummary>[]>(
    () => [
      {
        id: "pinnedOnly",
        label: t("notes.filter.pinnedOnly"),
        defaultValue: false,
        predicate: () => true,
      },
      {
        id: "authors",
        label: t("notes.filter.authors"),
        defaultValue: [],
        predicate: () => true,
        isActive: (value) => Array.isArray(value) && value.length > 0,
      },
      {
        id: "origin",
        label: t("notes.filter.origin"),
        defaultValue: [],
        predicate: () => true,
        isActive: (value) => Array.isArray(value) && value.length > 0,
      },
    ],
    [t],
  );

  // The hook is kept for what it still owns: the control state, the localStorage
  // persistence of view mode / sort / filters, and the reset button. Its
  // client-side pass is disabled by handing it no items.
  const { viewMode, setViewMode, controls } = useCollectionView<NoteSummary>({
    items: undefined,
    searchFields: () => [],
    sorters,
    filters,
    defaultSortId: "updated_at",
    defaultSortDirection: "desc",
    defaultViewMode: "list",
    persistenceKey: boardId ? `notes:${boardId}` : `notes:workspace:${slug}`,
  });

  const pinnedActive = controls.filterValues.pinnedOnly === true;
  // Memoised on the stored value, not the `?? []` result: a fresh [] literal
  // every render would re-key the query and refetch in a loop.
  const authorIds = useMemo(
    () => (controls.filterValues.authors ?? []) as string[],
    [controls.filterValues.authors],
  );
  const originValues = useMemo(
    () => (controls.filterValues.origin ?? []) as NoteOrigin[],
    [controls.filterValues.origin],
  );

  const debouncedSearch = useDebouncedValue(controls.search, SEARCH_DEBOUNCE_MS);

  const listParams = useMemo(
    () => ({
      q: debouncedSearch,
      orderBy: isOrderBy(controls.sortId) ? controls.sortId : "updated_at",
      direction: controls.sortDirection as NotesDirection,
      pinnedOnly: pinnedActive,
      authors: authorIds,
      kinds: kindsForOrigins(originValues),
    }),
    [
      debouncedSearch,
      controls.sortId,
      controls.sortDirection,
      pinnedActive,
      authorIds,
      originValues,
    ],
  );

  const {
    items: notes,
    totalCount,
    isLoading,
    isError: listFailed,
    isFetching: listFetching,
    isPlaceholderData: showingPreviousResult,
    refetch: refetchList,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useNotesList(slug, boardId, listParams);

  // One persistent status region: cleared the moment the search or a filter changes, then
  // given the count once typing pauses and the new result has landed, so a screen reader
  // hears one number per search.
  const querySignature = JSON.stringify([controls.search.trim(), pinnedActive, authorIds, originValues]);
  const settledSignature = useDebouncedValue(querySignature, RESULT_ANNOUNCE_DELAY_MS);
  const announcedSignature = useRef(querySignature);
  const [resultAnnouncement, setResultAnnouncement] = useState("");
  useEffect(() => {
    setResultAnnouncement("");
  }, [querySignature]);
  useEffect(() => {
    if (settledSignature !== querySignature || settledSignature === announcedSignature.current) return;
    if (listFetching || showingPreviousResult) return;
    announcedSignature.current = settledSignature;
    setResultAnnouncement(t("notes.resultCount", { count: totalCount }));
  }, [settledSignature, querySignature, listFetching, showingPreviousResult, totalCount, t]);

  // A filter/search is active whenever the request carries anything beyond the
  // sort. Distinguishes "this workspace has no notes" (onboarding empty state)
  // from "your filters matched nothing" (keep the toolbar so it can be undone).
  const hasActiveQuery =
    debouncedSearch.trim().length > 0 ||
    pinnedActive ||
    authorIds.length > 0 ||
    originValues.length > 0;

  // URL → editor: ?note=<id> is the deep-link source of truth (notification
  // links land here). With the list paginated, the target is often on a page
  // that was never fetched, so the id goes STRAIGHT to the detail query — list
  // membership is not a precondition for opening it. Mirrors BoardView's ?card=.
  const deepLinkId = noteParam;
  const openNoteId = editorOpen ? selectedNoteId : null;

  // The one authoritative source of the body — for the deep link and for a
  // clicked card alike. The list payload has no `content` at all now.
  const {
    data: fullSelectedNote,
    error: detailError,
    refetch: refetchDetail,
  } = useNote(slug, deepLinkId ?? openNoteId ?? undefined, boardId);

  // A failed ?note= is never stripped: the reader keeps the link they followed.
  // 403/404 cannot tell "deleted" from "no access", so neither is claimed.
  const deepLinkFailure: "unavailable" | "transient" | null =
    !noteParam || !detailError || fullSelectedNote?.id === noteParam
      ? null
      : isApiError(detailError) && (detailError.status === 403 || detailError.status === 404)
        ? "unavailable"
        : "transient";

  const clearNoteParam = useCallback(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete(NOTE_SEARCH_PARAM);
        return next;
      },
      { replace: true, state: location.state },
    );
  }, [setSearchParams, location.state]);

  useEffect(() => {
    const previous = previousNoteParam.current;
    previousNoteParam.current = noteParam;
    if (noteParam && fullSelectedNote?.id === noteParam) {
      setSelectedNoteId(noteParam);
      setEditorOpen(true);
    } else if (!noteParam && previous && selectedNoteId === previous) {
      // A save can refresh the detail before the approved URL close commits.
      // Follow removal of that deep link even if the refresh reopened it.
      setEditorOpen(false);
    }
  }, [noteParam, fullSelectedNote, selectedNoteId]);

  // Closing the editor must also drop the ?note= param, else the deep-link
  // effect re-opens it on the next render. Leaves other params untouched.
  const handleEditorOpenChange = useCallback(
    (open: boolean) => {
      setEditorOpen(open);
      if (!open) setContinueWritingNoteId(null);
      if (!open && noteParam) clearNoteParam();
    },
    [noteParam, clearNoteParam],
  );

  // The detail query follows ?note= first, so a kept-but-failed deep link must
  // give way, or the clicked note's body would never be requested.
  const openNote = useCallback(
    (note: NoteSummary) => {
      if (noteParam && noteParam !== note.id) clearNoteParam();
      setSelectedNoteId(note.id);
      setSelectedSummary(note);
      setEditorOpen(true);
    },
    [noteParam, clearNoteParam],
  );

  const isSelectedBodyLoaded =
    !!fullSelectedNote && fullSelectedNote.id === selectedNoteId;

  // A note opened from the list whose body request failed. (A failed ?note= link is
  // reported by the page banner instead; its sheet never opens.) 403/404 cannot tell
  // "deleted" from "no access", so both read as no longer available.
  const openedBodyFailure: NoteBodyFailure | null =
    !editorOpen || isSelectedBodyLoaded || !detailError || (noteParam !== null && noteParam !== selectedNoteId)
      ? null
      : isApiError(detailError) && (detailError.status === 403 || detailError.status === 404)
        ? "missing"
        : "failed";

  // The sheet opens on click, before the body has landed, so the metadata strip
  // and title are there immediately. Until the detail query answers, `content`
  // is an empty placeholder and `isBodyAuthoritative` is false, which keeps the
  // editor's writes shut — it can never save the placeholder over the real body.
  const editorNote = useMemo<Note | null>(() => {
    if (isSelectedBodyLoaded) return fullSelectedNote ?? null;
    if (!selectedSummary || selectedSummary.id !== selectedNoteId) return null;
    return { ...summaryToShell(selectedSummary), content: "" };
  }, [isSelectedBodyLoaded, fullSelectedNote, selectedSummary, selectedNoteId]);

  const authorOptions = useMemo(
    () =>
      (members ?? []).map((m) => ({
        value: m.user_id,
        label: m.name || m.email,
      })),
    [members],
  );

  if (isLoading) {
    return (
      <SkeletonRegion label={t("notes.loadingList")} className="space-y-[var(--page-section-gap)]">
        <Skeleton className="h-[44px]" />
        <div className="border-y border-border">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="flex min-h-[52px] items-center gap-6 border-b border-border px-2 last:border-b-0">
              <Skeleton className="h-4 w-[min(22rem,60%)]" />
              <Skeleton className="ml-auto h-3.5 w-24" />
            </div>
          ))}
        </div>
      </SkeletonRegion>
    );
  }

  const originOptions = [
    { value: "human", label: t("notes.origin.human") },
    { value: "agent", label: t("notes.origin.agent") },
  ];

  return (
    <div className="space-y-[var(--page-section-gap)]">
      {/* Board tab: one slim line (the board chrome already says where you
          are). Workspace page keeps the full header. */}
      <PageHeader
        slim={compact}
        title={t(boardId ? "notes.boardTitle" : "notes.workspaceTitle")}
        actions={
          <div className="flex items-center gap-2">
            {boardId ? (
              <ExportButton
                endpoint={`/workspaces/${slug}/boards/${boardId}/notes/export`}
                defaultFilename={`${boardId}.valaris.notes.json`}
                entityLabel={t("export.entity.notes")}
              />
            ) : null}
            <FrozenActionTooltip frozen={isFrozen}>
              <Button onClick={() => setCreateOpen(true)} disabled={isFrozen}>
                <Plus className="h-4 w-4" />
                {t("notes.newNote")}
              </Button>
            </FrozenActionTooltip>
          </div>
        }
      />

      {deepLinkFailure === "unavailable" ? (
        <EmptyState
          className="py-2"
          title={t("notes.reading.bodyMissingTitle")}
          description={t("notes.deepLink.unavailable")}
          action={
            <Button type="button" variant="outline" onClick={clearNoteParam}>
              {t("notes.deepLink.back")}
            </Button>
          }
        />
      ) : deepLinkFailure ? (
        <EmptyState
          variant="error"
          className="py-2"
          title={t("notes.reading.bodyLoadFailedTitle")}
          description={t("notes.deepLink.loadFailed")}
          onRetry={() => void refetchDetail()}
        />
      ) : null}

      <p role="status" data-testid="note-list-result-status" className="sr-only">
        {resultAnnouncement}
      </p>

      {listFailed && notes.length === 0 ? (
        <EmptyState
          variant="error"
          title={t("notes.listLoadFailedTitle")}
          description={t("notes.listLoadFailed")}
          onRetry={() => void refetchList()}
          retrying={listFetching}
        />
      ) : totalCount === 0 && !hasActiveQuery ? (
        <EmptyState
          title={t("notes.empty")}
          description={t("notes.emptyDescription")}
          // The header's New note is the page's one primary; this is the same action, quieter.
          action={
            <FrozenActionTooltip frozen={isFrozen}>
              <Button
                variant="outline"
                onClick={() => setCreateOpen(true)}
                disabled={isFrozen}
              >
                <Plus className="h-4 w-4" />
                {t("notes.newNote")}
              </Button>
            </FrozenActionTooltip>
          }
        />
      ) : (
        <>
          <CollectionToolbar
            controls={controls}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            searchPlaceholder={t("notes.searchPlaceholder")}
            resultLabel={t("collection.resultCount", {
              count: notes.length,
              total: totalCount,
            })}
            filterSlot={
              <>
                <FilterToggle
                  label={t("notes.filter.pinnedOnly")}
                  active={pinnedActive}
                  onChange={(next) => controls.setFilterValue("pinnedOnly", next)}
                  icon={<Pin className="h-3.5 w-3.5" />}
                />
                <FilterMultiSelect
                  label={t("notes.filter.origin")}
                  options={originOptions}
                  value={originValues}
                  onChange={(next) => controls.setFilterValue("origin", next)}
                />
                <FilterMultiSelect
                  label={t("notes.filter.authors")}
                  options={authorOptions}
                  value={authorIds}
                  onChange={(next) => controls.setFilterValue("authors", next)}
                />
              </>
            }
          />

          <div>
            <CollectionLayout
              items={notes}
              viewMode={viewMode}
              getKey={(n) => n.id}
              gridClassName="gap-x-8 gap-y-0"
              listClassName="overflow-visible rounded-none border-0 border-y border-border bg-transparent divide-border"
              renderGrid={(note) => (
                <NoteCard
                  note={note}
                  href={buildNoteLink({ slug, boardId, noteId: note.id })}
                  authorName={authorName(note.created_by)}
                  onOpen={() => openNote(note)}
                />
              )}
              renderList={(note) => (
                <NoteRow
                  note={note}
                  href={buildNoteLink({ slug, boardId, noteId: note.id })}
                  authorName={authorName(note.created_by)}
                  onOpen={() => openNote(note)}
                />
              )}
              emptyState={
                <div className="grid justify-items-start gap-3 border-y border-border px-2 py-8">
                  <p className="text-body text-ink-2">{t("collection.noResults")}</p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={controls.resetFilters}
                  >
                    {t("collection.clear")}
                  </Button>
                </div>
              }
            />
          </div>

          {hasNextPage ? (
            <div className="flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : null}
                {t("collection.loadMore")}
              </Button>
            </div>
          ) : null}
        </>
      )}

      <CreateNoteDialog
        slug={slug}
        boardId={boardId}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onContinue={(saved) => {
          setContinueWritingNoteId(saved.id);
          setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            next.delete(REVISION_SEARCH_PARAM);
            next.set(NOTE_SEARCH_PARAM, saved.id);
            return next;
          }, { state: location.state });
        }}
      />

      {editorNote ? (
        <NoteEditor
          note={editorNote}
          isBodyAuthoritative={isSelectedBodyLoaded}
          isFrozen={isFrozen}
          slug={slug}
          boardId={boardId}
          open={editorOpen}
          onOpenChange={handleEditorOpenChange}
          initialMode={editorNote.id === continueWritingNoteId ? "edit" : DEFAULT_NOTE_VIEW_MODE}
          bodyFailure={openedBodyFailure}
          onRetryBody={() => void refetchDetail()}
        />
      ) : null}
    </div>
  );
}
