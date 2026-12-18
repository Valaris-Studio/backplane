// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { RequestDecision } from "@/features/resolution/DecisionRequest";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Check, CircleHelp, Copy, Unlink } from "lucide-react";
import { useUpdateCard, useDeleteCard } from "../api/use-cards";
import { useCardDependencies } from "../api/use-dependencies";
import { useOptimisticCardMove } from "../hooks/use-optimistic-card-move";
import type { CardDetailFailure } from "../api/use-card-detail";
import { useCardExecutions } from "@/features/agents/hooks/useAgentMetrics";
import type { ExecutionSummary } from "@/features/agents/api/agents";
import { usePipelineConfig } from "@/features/agents/hooks/usePipelineConfig";
import { useNotes, useUpdateNote } from "@/features/notes/api/use-notes";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import { useOpenItemTitle } from "@/features/goto/use-document-title";
import { CardSheetHeader } from "./CardSheetHeader";
import { CardSectionTabs, type CardSection } from "./CardSectionTabs";
import { CardSheetPeople } from "./card-sheet/CardSheetPeople";
import { CardSheetBlockers, isDependencyMet } from "./card-sheet/CardSheetBlockers";
import { CardSheetFoot } from "./card-sheet/CardSheetFoot";
import { CardSheetSkeleton } from "./card-sheet/CardSheetSkeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import {
  sheetGroupHeading, sheetIconButton, sheetLink, sheetMarginGroup, sheetMarginLabel, sheetSectionTitle, sheetSections,
} from "./card-sheet/sheet-styles";
import { EntityLink } from "@/components/shared/EntityLink";
import { CardSessionsSection, LinkedSessionsJump, useLinkedSessionsJump } from "@/features/sessions/components/LinkedSessionsSection";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { UnsavedChangesPrompt } from "@/components/ui/unsaved-changes-prompt";
import { Prose, Row, RowList, StatusLabel, type LampKind } from "@/components/signal";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { useMediaQuery } from "@/hooks/use-media-query";
import { useNavigationGuard } from "@/providers/NavigationGuardProvider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RichTextEditor } from "@/components/shared/RichTextEditor";
import { CardCompletionSection } from "./CardCompletionSection";
import { DependenciesSection } from "./DependenciesSection";
import { StuckReasonsPanel } from "./StuckReasonsPanel";
import { computeStuckReasons } from "../utils/stuckReasons";
import { buildCardLink, parseCardLink } from "../utils/card-link";
import { statusLabel } from "../utils/status-label";
import { priorityLabel } from "../utils/priority-label";
import { isImmutableNoteKind } from "@/features/notes/lib/noteKinds";
import { copyTextToClipboard } from "@/lib/clipboard";
import { isAccessUnavailable } from "@/lib/api-error";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import { formatShortDate } from "@/lib/format";
import { SheetWhen } from "./card-sheet/SheetWhen";
import { cn } from "@/lib/utils";
import type { Card, CardDependenciesView, CardType, Column, Priority } from "@/types/kanban";
import type { Note } from "@/types/note";

const NO_DEPENDENCIES: CardDependenciesView = { depends_on: [], blocks: [] };

// Where a link elsewhere in the sheet sends focus: the people, what this card waits for,
// what it blocks, or the person's sessions on it.
type JumpTarget = "participants" | "dependencies" | "blocked" | "sessions";

interface Props {
  card: Card | null;
  columns: Column[];
  boardName?: string;
  slug: string;
  boardId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Swap the sheet to another card on this board (card-reference links). */
  onOpenCard?: (cardId: string) => void;
  /** Frozen boards reject card mutations — gate the affordances up front. */
  isFrozen?: boolean;
  /**
   * False while `card.description` may still be the board's summary EXCERPT.
   * Saving then would persist the excerpt over the stored body, so writes stay
   * shut until the full card read lands. Defaults true for callers that pass a
   * card they already hold in full.
   */
  isDetailLoaded?: boolean;
  detailFailure?: CardDetailFailure;
  isDetailFetching?: boolean;
  onRetryDetail?: () => void;
}

function isExecutionInFlight(execution: ExecutionSummary): boolean {
  return (execution.status === "started" || execution.status === "running") && execution.completed_at === null;
}

function descriptionsMatch(draft: string, saved: string): boolean {
  if (draft === saved) return true;
  try {
    const draftDocument = JSON.parse(draft);
    const savedDocument = JSON.parse(saved);
    // The API serializes rich text with spaces and escaped Unicode, while
    // TipTap emits compact JSON. Those byte changes are not another edit.
    return draftDocument?.type === "doc" && savedDocument?.type === "doc" &&
      JSON.stringify(draftDocument) === JSON.stringify(savedDocument);
  } catch {
    return false;
  }
}

type DraftField = "title" | "description" | "card_type" | "priority" | "column_id" | "due_date" | "status" | "labels";

export function CardDetailSheet({
  card,
  columns,
  boardName,
  slug,
  boardId,
  open,
  onOpenChange,
  onOpenCard,
  isFrozen = false,
  isDetailLoaded = true,
  detailFailure = null,
  isDetailFetching = false,
  onRetryDetail,
}: Props) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const rootId = useId();
  const fieldId = (name: string) => `${rootId}-${name}`;
  const sessionsJump = useLinkedSessionsJump();
  const returnNavigation = useReturnNavigation();
  useOpenItemTitle(open ? card?.title : undefined);
  const entry = useLocation().key;
  const sectionSlot = `card-section:${slug}/${boardId}/${card?.id}`;
  const scope = JSON.stringify([sectionSlot, entry, open, detailFailure]);
  const initialView = (): { scope: string; section: CardSection; properties: boolean; formatting: boolean } => ({
    scope, section: returnNavigation?.readView<CardSection>(sectionSlot) ?? "card",
    properties: false, formatting: false,
  });
  const [view, setView] = useState(initialView);
  if (view.scope !== scope) setView(initialView());
  const focusTarget = useRef<JumpTarget | null>(null);
  const participants = useRef<HTMLDivElement>(null);
  const upstreamHeading = useRef<HTMLHeadingElement>(null);
  const downstreamHeading = useRef<HTMLHeadingElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const pointerInEditor = useRef(false);
  function showFormatting() {
    if (canEdit) setView((previous) => (previous.formatting ? previous : { ...previous, formatting: true }));
  }
  // The toolbar enters above the text and pushes it down. Inserted while a press is still
  // under way it moves the target from under the pointer, and the click lands on the
  // toolbar instead (a diagram's "Edit diagram" never opened). A tap's focus and click
  // arrive in one task, so one tick later is always after the click.
  function showFormattingAfterPress() {
    window.setTimeout(showFormatting, 0);
  }
  const scrollBody = useRef<HTMLDivElement>(null);
  function selectSection(section: CardSection) {
    returnNavigation?.writeView(sectionSlot, section);
    setView((previous) => ({ ...previous, section }));
  }
  function jumpTo(target: JumpTarget) {
    focusTarget.current = target;
    selectSection(target === "participants" ? "card" : "related");
  }
  useLayoutEffect(() => {
    scrollBody.current?.scrollTo?.(0, 0);
  }, [scope, view.section]);
  useLayoutEffect(() => {
    const target = focusTarget.current;
    focusTarget.current = null;
    if (target === "sessions") sessionsJump.jump();
    if (target === "participants") participants.current?.focus();
    if (target === "dependencies") upstreamHeading.current?.focus();
    if (target === "blocked") downstreamHeading.current?.focus();
  });
  const [title, setTitle] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const saveAttempt = useRef(0);
  const draftEditVersion = useRef(0);
  const fieldsEditedDuringSave = useRef(new Set<DraftField>());
  const acknowledgedFields = useRef<Partial<Pick<Card, DraftField>>>({});
  const sourceBeforeAcknowledgment = useRef<Card | null>(null);
  const approvedClose = useRef(false);
  const previousSource = useRef<{ card: Card | null; open: boolean; slug: string; boardId: string; isDetailLoaded: boolean; hasLoadedDetail: boolean; savingDraft: boolean } | null>(null);
  const [description, setDescription] = useState("");
  const [cardType, setCardType] = useState<CardType>("task");
  const [priority, setPriority] = useState<Priority>("medium");
  const [columnId, setColumnId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [status, setStatus] = useState("");
  const [labelsText, setLabelsText] = useState("");
  const updateCard = useUpdateCard(slug, boardId);
  const moveCard = useOptimisticCardMove(slug, boardId);
  const deleteCard = useDeleteCard(slug, boardId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [idCopied, setIdCopied] = useState(false);
  // The card's updated_at as returned by this person's own save in this sheet. The foot says
  // "Saved" only while the card still carries it; any later write (an agent, a move, someone
  // else) makes it a plain last update again.
  const [ownSaveStamp, setOwnSaveStamp] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [branchCopied, setBranchCopied] = useState(false);
  // Card-scoped: the backend filters by this card, so a done card's full
  // pipeline history is returned regardless of how old it is (was empty before —
  // the workspace-wide newest-50 fetch never contained an old card's rows).
  const canReadCardRelations = open && card !== null && detailFailure === null;
  const executionHistory = useCardExecutions(slug, canReadCardRelations ? card.id : undefined);
  const historyAccessDenied = isAccessUnavailable(executionHistory.error);
  const historyUnavailable = executionHistory.data === null || historyAccessDenied;
  const historyRetryable = executionHistory.isError && !historyAccessDenied;
  const executions = historyUnavailable ? undefined : executionHistory.data;
  const { data: cardNotes } = useNotes(slug, boardId, {
    cardId: card?.id,
    // An absent cardId selects the unfiltered full-body list, not an empty list.
    enabled: canReadCardRelations,
  });
  const [linkNoteOpen, setLinkNoteOpen] = useState(false);
  // The board-wide list feeds the link-note picker only, and it is the
  // UNPAGINATED endpoint — full ProseMirror bodies for every note on the
  // board — so it stays disabled until the picker opens. Its cache entry
  // (noteKeys.byBoard) is NOT shared with the notes page, whose browse list
  // lives under noteKeys.list.
  const { data: boardNotes } = useNotes(slug, boardId, { enabled: canReadCardRelations && linkNoteOpen });
  const updateNote = useUpdateNote(slug, boardId);
  const [noteLinkError, setNoteLinkError] = useState<unknown>(null);
  // A confirmation or picker belongs to the writable card on which it opened.
  // Reset before React can commit the same mounted sheet with a new target.
  const actionScope = JSON.stringify([slug, boardId, card?.id, open, isFrozen, detailFailure]);
  const [previousActionScope, setPreviousActionScope] = useState(actionScope);
  if (previousActionScope !== actionScope) {
    setPreviousActionScope(actionScope);
    setConfirmDelete(false);
    setDeleteError(null);
    setLinkNoteOpen(false);
    setNoteLinkError(null);
    setOwnSaveStamp(null);
  }
  // preferDetail: the backend writes the user-actionable copy into `detail`
  // for link validation (wrong board, workspace-level note, immutable kind).
  const noteLinkErrorMessage =
    noteLinkError === null
      ? null
      : resolveApiErrorMessage(noteLinkError, t, i18n, {
          preferDetail: true,
          fallbackKey: "agentic.card.noteLinkError",
        });
  const { pipelineConfig } = usePipelineConfig(slug);

  // Shared by the picker save and the per-row unlink; closing the (possibly
  // already-closed) picker on success keeps one code path.
  function setNoteCardLink(noteId: string, targetCardId: string | null) {
    if (isFrozen) return;
    setNoteLinkError(null);
    updateNote.mutate(
      { noteId, card_id: targetCardId },
      {
        onSuccess: () => setLinkNoteOpen(false),
        onError: setNoteLinkError,
      },
    );
  }

  const agentParticipants = useMemo(
    () => card?.participants?.filter((p) => p.agent_id != null) ?? [],
    [card?.participants],
  );

  // UX-3: prefer the first-class `pr_url` column. Fall back to parsing the
  // legacy "PR: <url>" footer for historical cards where the column is null.
  const prUrl = useMemo(() => {
    if (card?.pr_url) return card.pr_url;
    if (!card?.description) return null;
    const match = card.description.match(/https:\/\/github\.com\/[^\s]+\/pull\/\d+/);
    return match ? match[0] : null;
  }, [card?.pr_url, card?.description]);

  const latestReview = useMemo<"approve" | "request_changes" | null>(() => {
    if (!cardNotes?.length) return null;
    const newest = [...cardNotes].sort((a, b) =>
      b.created_at < a.created_at ? -1 : 1,
    );
    for (const n of newest) {
      const match = n.title.match(/^Review:\s+\S+\s+[—-]\s+(approve|request_changes)\s*$/);
      if (match) return match[1] as "approve" | "request_changes";
    }
    return null;
  }, [cardNotes]);

  const activeExecutionId = card?.active_execution_id;
  const { cardExecutions, latestExecution } = useMemo(() => {
    const history = card && executions
      ? executions.filter((execution) => execution.cards_affected?.includes(card.id))
        .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
      : [];
    let latestExecution = history[0];
    if (activeExecutionId) {
      const pointed = history.find((execution) => execution.id === activeExecutionId);
      // Card presence accounts for abandoned runners. Retain its pointer when
      // still active or outside the page, until history confirms its run ended.
      latestExecution = pointed;
      if (pointed && !isExecutionInFlight(pointed)) {
        const previousStart = Date.parse(pointed.started_at);
        latestExecution = history.find((execution) =>
          isExecutionInFlight(execution) && Date.parse(execution.started_at) >= previousStart,
        ) ?? history[0];
      }
    }
    return { cardExecutions: history.slice(0, 5), latestExecution };
  }, [card, executions, activeExecutionId]);

  const awaitingPromptStages = useMemo(() => {
    if (!card || !executions) return [];
    const seen = new Set<string>();
    const rows: { role: string; stage: string }[] = [];
    for (const e of executions) {
      if (e.status !== "skipped") continue;
      if (!e.cards_affected?.includes(card.id)) continue;
      if (!e.role || !e.action) continue;
      const key = `${e.role}\u0000${e.action}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ role: e.role, stage: e.action });
    }
    return rows;
  }, [card, executions]);

  const sortedCardNotes = useMemo(() => {
    if (!cardNotes) return [];
    return [...cardNotes]
      .sort((a, b) => (b.created_at < a.created_at ? -1 : 1))
      .slice(0, 10);
  }, [cardNotes]);

  const currentColumn = useMemo(
    () => columns.find((c) => c.id === card?.column_id) ?? null,
    [columns, card?.column_id],
  );

  const stuckReasons = useMemo(() => {
    if (!card) return [];
    return computeStuckReasons({
      card,
      column: currentColumn,
      cardExecutions,
      awaitingPromptCount: awaitingPromptStages.length,
      latestReview,
      pipelineStages: pipelineConfig?.stages,
    });
  }, [
    card,
    currentColumn,
    cardExecutions,
    awaitingPromptStages.length,
    latestReview,
    pipelineConfig?.stages,
  ]);

  const isDoneColumn = currentColumn?.column_type === "done";

  // The board summary already counts each card's links, so a card without any never asks.
  const hasDependencyLinks = (card?.depends_on_count ?? 0) + (card?.blocks_count ?? 0) > 0 ||
    card?.dependency_status === "blocked";
  const dependencyQuery = useCardDependencies(slug, boardId, canReadCardRelations && hasDependencyLinks ? card.id : undefined);
  const dependencies = hasDependencyLinks ? dependencyQuery.data : NO_DEPENDENCIES;
  const unmetBlockerCount = dependencies?.depends_on.filter((dependency) => !isDependencyMet(dependency)).length;

  // The decision request can be asked about a selection in the description; say so while one exists.
  const descriptionPaper = useRef<HTMLDivElement>(null);
  const [descriptionSelected, setDescriptionSelected] = useState(false);
  useEffect(() => {
    if (!open) return;
    function trackSelection() {
      const selection = window.getSelection();
      const paper = descriptionPaper.current;
      setDescriptionSelected(!!paper && !!selection && !selection.isCollapsed &&
        paper.contains(selection.anchorNode) && paper.contains(selection.focusNode));
    }
    document.addEventListener("selectionchange", trackSelection);
    return () => document.removeEventListener("selectionchange", trackSelection);
  }, [open]);
  const compactViewport = useMediaQuery("(max-width: 639px)");
  const [decisionControls, setDecisionControls] = useState<HTMLDivElement | null>(null);

  useEffect(() => () => {
    // A committed request still refreshes its own card, but its completion
    // cannot close or report an error in a different editor lifetime.
    saveAttempt.current += 1;
  }, [card?.id, open, slug, boardId]);

  const resetDraft = useCallback(() => {
    saveAttempt.current += 1;
    fieldsEditedDuringSave.current.clear();
    acknowledgedFields.current = {};
    sourceBeforeAcknowledgment.current = null;
    setSavingDraft(false);
    setSaveError(null);
    setTitle(card?.title ?? "");
    setDescription(card?.description ?? "");
    setCardType(card?.card_type ?? "task");
    setPriority(card?.priority ?? "medium");
    setColumnId(card?.column_id ?? "");
    setDueDate(card?.due_date ?? "");
    setStatus(card?.status ?? "");
    setLabelsText(card?.labels?.join(", ") ?? "");
    if (!card) {
      setConfirmDelete(false);
      setLinkNoteOpen(false);
      setDeleteError(null);
      setNoteLinkError(null);
    }
  }, [card]);

  const draftMatches = useCallback((saved: Card) => {
    const normalizedLabels = labelsText.split(",").map((label) => label.trim()).filter(Boolean).join(", ");
    return title.trim() === saved.title && descriptionsMatch(description, saved.description) &&
      cardType === saved.card_type && priority === saved.priority && columnId === saved.column_id &&
      dueDate === (saved.due_date ?? "") && status === (saved.status ?? "") &&
      normalizedLabels === (saved.labels?.join(", ") ?? "");
  }, [title, description, cardType, priority, columnId, dueDate, status, labelsText]);

  function acknowledgmentPending(saved: Card): boolean {
    // Observer notifications can coalesce: a newer remote snapshot may arrive
    // instead of the exact response. Either completes delivery to this editor.
    if (saved !== sourceBeforeAcknowledgment.current) return false;
    return Object.entries(acknowledgedFields.current).some(([field, value]) => {
      const current = saved[field as DraftField];
      return field === "description"
        ? !descriptionsMatch(current as string, value as string)
        : JSON.stringify(current) !== JSON.stringify(value);
    });
  }

  useEffect(() => {
    const previous = previousSource.current;
    const sameEditor = previous?.open && open && previous.card?.id === card?.id &&
      previous.slug === slug && previous.boardId === boardId;
    const hadLoadedDetail = !!sameEditor && previous?.hasLoadedDetail === true;
    previousSource.current = { card, open, slug, boardId, isDetailLoaded, hasLoadedDetail: isDetailLoaded || hadLoadedDetail, savingDraft };
    if (!card) {
      if (previous?.card) resetDraft();
      return;
    }
    if (!open || (previous?.card === card && previous.open === open &&
        previous.slug === slug && previous.boardId === boardId && previous.isDetailLoaded === isDetailLoaded &&
        previous.savingDraft === savingDraft)) return;
    // Only first hydration initializes the draft. A successful retry after an
    // outage must reconcile an already-loaded editor, preserving local edits.
    if (!sameEditor || !previous?.card || (!hadLoadedDetail && isDetailLoaded)) {
      resetDraft();
      return;
    }
    // Keep each local edit, including a rejected move, while untouched fields
    // adopt remote completion changes instead of writing stale values back.
    const saved = previous.card;
    const waitingForAcknowledgment = acknowledgmentPending(card);
    // Observing the response completes delivery. Later remote edits must not
    // reactivate an old acknowledgment as a new pending save.
    if (!waitingForAcknowledgment) acknowledgedFields.current = {};
    function reconcile<Value>(
      field: DraftField, value: Value, before: Value, after: Value,
      equals: (left: Value, right: Value) => boolean = (left, right) => left === right,
    ): Value {
      // A user can undo to the old saved value while a different value is
      // committing. Equality with that old value does not make it untouched.
      if (fieldsEditedDuringSave.current.has(field)) {
        // Mutation completion can render before React Query delivers its saved
        // card to the parent. The old prop cannot acknowledge a later edit.
        if (savingDraft || waitingForAcknowledgment || !equals(value, after)) return value;
        fieldsEditedDuringSave.current.delete(field);
      }
      // Canonical serialization is not user input. Keep equivalent raw draft
      // bytes, including when one independently committed operation fails.
      if (equals(value, after)) return value;
      return equals(value, before) ? after : value;
    }
    setTitle(reconcile("title", title, saved.title, card.title, (left, right) => left.trim() === right));
    setDescription(reconcile("description", description, saved.description, card.description, descriptionsMatch));
    setCardType(reconcile("card_type", cardType, saved.card_type, card.card_type));
    setPriority(reconcile("priority", priority, saved.priority, card.priority));
    setColumnId(reconcile("column_id", columnId, saved.column_id, card.column_id));
    setDueDate(reconcile("due_date", dueDate, saved.due_date ?? "", card.due_date ?? ""));
    setStatus(reconcile("status", status, saved.status ?? "", card.status ?? ""));
    setLabelsText(reconcile("labels", labelsText, saved.labels?.join(", ") ?? "", card.labels?.join(", ") ?? "",
      (left, right) => left.split(",").map((label) => label.trim()).filter(Boolean).join(", ") === right));
  }, [card, open, slug, boardId, isDetailLoaded, resetDraft, title, description,
    cardType, priority, columnId, dueDate, status, labelsText, savingDraft]);

  function copyCardId() {
    if (!card) return;
    void copyTextToClipboard(card.id).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setIdCopied(true);
      window.setTimeout(() => setIdCopied(false), 1500);
    });
  }

  function copyBranchName() {
    if (!card?.branch_name) return;
    void copyTextToClipboard(card.branch_name).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setBranchCopied(true);
      window.setTimeout(() => setBranchCopied(false), 1500);
    });
  }

  function copyCardLinkToClipboard() {
    if (!card) return;
    const url = `${window.location.origin}${buildCardLink({ slug, boardId, cardId: card.id })}`;
    void copyTextToClipboard(url).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1500);
    });
  }

  function handleDelete() {
    if (!card || !confirmDelete || isFrozen || deleteCard.isPending) return;
    setDeleteError(null);
    deleteCard.mutate(card.id, {
      onSuccess: () => {
        setConfirmDelete(false);
        // Deleting the card is not discarding unsaved edits — bypass the
        // guard rather than prompting to save a card that no longer exists.
        guard.closeAnyway();
      },
      onError: () => {
        setDeleteError(t("cards.delete.error"));
      },
    });
  }

  function closeApproved() {
    // The modal already obtained Save/Discard consent. Its query update must
    // not open a second prompt before React has committed the cleared draft.
    approvedClose.current = true;
    onOpenChange(false);
    queueMicrotask(() => { approvedClose.current = false; });
  }

  function editDraft<Value>(field: DraftField, setValue: (value: Value) => void, value: Value) {
    draftEditVersion.current += 1;
    if (savingDraft || (card && acknowledgmentPending(card))) fieldsEditedDuringSave.current.add(field);
    else fieldsEditedDuringSave.current.delete(field);
    setValue(value);
  }

  async function saveDraft(closeAfterSave: boolean): Promise<boolean> {
    if (!card || !isDetailLoaded || detailFailure || isFrozen || !title.trim() || savingDraft || acknowledgmentPending(card)) return false;
    const currentAttempt = ++saveAttempt.current;
    const submittedEditVersion = draftEditVersion.current;
    fieldsEditedDuringSave.current.clear();
    acknowledgedFields.current = {};
    sourceBeforeAcknowledgment.current = null;
    const reportError = (error: unknown) => {
      if (saveAttempt.current === currentAttempt) setSaveError(error);
    };
    setSavingDraft(true);
    setSaveError(null);
    const writes: Promise<boolean>[] = [];
    const ownWriteStamps: string[] = [];
    const parsedLabels = labelsText
      .split(",")
      .map((l) => l.trim())
      .filter(Boolean);
    // Omit untouched fields: another actor may have changed them since this
    // card was observed, even when no refresh signal has reached this tab.
    const changedFields: Partial<Pick<Card, "title" | "description" | "card_type" | "priority" | "due_date" | "status" | "labels">> = {};
    if (title.trim() !== card.title) changedFields.title = title.trim();
    if (!descriptionsMatch(description, card.description)) changedFields.description = description;
    if (cardType !== card.card_type) changedFields.card_type = cardType;
    if (priority !== card.priority) changedFields.priority = priority;
    if (dueDate !== (card.due_date ?? "")) changedFields.due_date = dueDate || null;
    if (status !== (card.status ?? "")) changedFields.status = status || null;
    if (parsedLabels.join(", ") !== (card.labels?.join(", ") ?? "")) {
      changedFields.labels = parsedLabels.length > 0 ? parsedLabels : null;
    }

    // A column change is NOT a plain field PATCH — update_card has no
    // column_id field and now rejects it outright; only /move does. Moving
    // owns the fractional position, the Done-merge gate, and the column-change
    // activity, so route it through the move endpoint. Append to the end of
    // the target column following the max_position + 1024 convention.
    const columnChanged = columnId !== card.column_id;
    if (columnChanged) {
      const target = columns.find((c) => c.id === columnId);
      const maxPosition = target?.cards.reduce(
        (max, c) => (c.position > max ? c.position : max),
        0,
      ) ?? 0;
      writes.push(new Promise<boolean>((resolve) => {
        moveCard.mutate({
          cardId: card.id,
          column_id: columnId,
          position: maxPosition + 1024,
        }, {
          onSuccess: (saved) => {
            if (saveAttempt.current === currentAttempt) {
              sourceBeforeAcknowledgment.current = previousSource.current?.card ?? card;
              acknowledgedFields.current.column_id = saved.column_id;
              ownWriteStamps.push(saved.updated_at);
            }
            resolve(true);
          },
          onError: (error) => { reportError(error); resolve(false); },
        });
      }));
    }

    if (Object.keys(changedFields).length > 0) {
      writes.push(new Promise<boolean>((resolve) => updateCard.mutate(
        { cardId: card.id, ...changedFields },
        {
          onSuccess: (saved) => {
            if (saveAttempt.current === currentAttempt) {
              // The response may include fields committed by a separate move;
              // this request acknowledges only the fields it actually wrote.
              sourceBeforeAcknowledgment.current = previousSource.current?.card ?? card;
              Object.assign(acknowledgedFields.current, Object.fromEntries(
                Object.keys(changedFields).map((field) => [field, saved[field as DraftField]]),
              ));
              ownWriteStamps.push(saved.updated_at);
            }
            resolve(true);
          },
          onError: (error) => { reportError(error); resolve(false); },
        },
      )));
    }
    // These endpoints commit independently. A successful field update cannot
    // hide a failed move; keep the draft until both requested writes succeed.
    const succeeded = (await Promise.all(writes)).every(Boolean);
    if (saveAttempt.current !== currentAttempt) return false;
    setSavingDraft(false);
    // A successful request commits only the submitted draft. Later input must
    // keep this editor (and any pending route departure) open for another save.
    const draftCommitted = succeeded && draftEditVersion.current === submittedEditVersion;
    if (draftCommitted) setOwnSaveStamp(latestStamp(ownWriteStamps));
    if (draftCommitted && closeAfterSave) closeApproved();
    return draftCommitted;
  }

  function handleSave() { void saveDraft(true); }

  // Save only activates when an editable field actually diverges from the
  // card's persisted value. Participants/dependencies save through their own
  // immediate mutations, so they're intentionally excluded here. Normalize the
  // same way handleSave does (trim title, comma-split labels) so cosmetic
  // whitespace doesn't read as a change.
  const isDirty = card !== null && (!draftMatches(card) ||
    (fieldsEditedDuringSave.current.size > 0 && (savingDraft || acknowledgmentPending(card))));

  const saveDisabled =
    savingDraft ||
    (card !== null && acknowledgmentPending(card)) ||
    updateCard.isPending ||
    moveCard.isPending ||
    !title.trim() ||
    !isDirty ||
    isFrozen ||
    !isDetailLoaded;
  const saveLabel = savingDraft || updateCard.isPending || moveCard.isPending ? t("common.saving") : t("common.save");

  const guard = useUnsavedChangesGuard({
    isDirty,
    onClose: closeApproved,
    onSave: handleSave,
    canSave: !saveDisabled,
    onDiscard: resetDraft,
  });

  useNavigationGuard({
    isDirty: open && isDirty,
    canSave: !saveDisabled,
    save: () => saveDraft(false),
    discard: resetDraft,
    leavesScope: (next, current) => !approvedClose.current && (
      next.pathname !== current.pathname ||
      new URLSearchParams(next.search).get("card") !== new URLSearchParams(current.search).get("card")
    ),
  });

  // Capture-phase so card-reference anchors anywhere in the sheet body
  // (description rich text, dependency chips) are intercepted before tiptap's
  // own link handling or the browser's full navigation. Modifier/middle
  // clicks keep their native open-in-new-tab behavior.
  function handleCardLinkCapture(event: React.MouseEvent<HTMLDivElement>) {
    if (!onOpenCard || event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as HTMLElement).closest?.("a[href]");
    if (!anchor || !event.currentTarget.contains(anchor)) return;
    const reference = parseCardLink(anchor.getAttribute("href") ?? "");
    if (!reference) return;
    event.preventDefault();
    event.stopPropagation();
    if (reference.slug === slug && reference.boardId === boardId) {
      onOpenCard(reference.cardId);
    } else {
      navigate(buildCardLink(reference));
    }
  }

  const canEdit = isDetailLoaded && !isFrozen;
  const summaryId = historyUnavailable ? undefined : latestExecution?.id ?? (isDetailLoaded ? activeExecutionId : undefined);
  const historyLoaded = executions !== undefined && !executionHistory.isError;
  const draftColumn = columns.find((column) => column.id === columnId) ?? currentColumn;
  const descriptionIsBlank = isBlankDescription(description);
  const draftLabels = labelsText.split(",").map((label) => label.trim()).filter(Boolean);
  const overdue = !!dueDate && dueDate < localIsoDate(new Date()) && draftColumn?.column_type !== "done";
  const decisionDisabled = isFrozen || !isDetailLoaded || isDirty;

  return (
    <Sheet open={open} onOpenChange={guard.handleOpenChange}>
      {/* overflow-hidden + p-0 hand scroll ownership to the inner body so the
          head and foot stay pinned however tall a tab gets. The close sits at the
          end of the head's first row; on a phone, at the left of the top bar (comp 08). */}
      <SheetContent
        side="right"
        className="gap-0 overflow-hidden p-0"
        closeClassName="z-20 right-[20px] top-[16px] max-sm:left-[4px] max-sm:right-auto max-sm:top-[4px] max-sm:size-[44px]"
        // Focus lands on the sheet itself: its name (the card's title) is announced and no
        // control or editor lights up until the person moves.
        initialFocus="container"
        // Width is the comp's 704px reading width by default; the operator's
        // own width, once dragged, is remembered under the same key as before.
        resizable
        resizeStorageKey="card-detail"
        defaultWidth={704}
        minWidth={576}
        maxWidth={1440}
        resizeHandleLabel={t("common.resizePanel")}
      >
        <SheetTitle className="sr-only">{card && !detailFailure && card.title ? card.title : t("cards.editTitle")}</SheetTitle>

        {detailFailure ? (
          <div className="flex-1 overflow-y-auto px-[16px] pb-[24px] pt-[40px] sm:pl-[30px] sm:pr-[28px] sm:pt-[32px]">
            {detailFailure === "transient" && onRetryDetail ? (
              <EmptyState
                variant="error"
                title={t("cards.sheet.loadErrorTitle")}
                description={t("cards.deepLink.loadError")}
                onRetry={onRetryDetail}
                retrying={isDetailFetching}
                secondaryAction={<Button variant="outline" onClick={guard.requestClose}>{t("cards.sheet.backToBoard")}</Button>}
              />
            ) : (
              <EmptyState
                variant={detailFailure === "transient" ? "error" : "empty"}
                title={t(detailFailure === "transient" ? "cards.sheet.loadErrorTitle" : "cards.sheet.unavailableTitle")}
                description={t(detailFailure === "transient" ? "cards.deepLink.loadError" : "cards.deepLink.unavailable")}
                action={<Button onClick={guard.requestClose}>{t("cards.sheet.backToBoard")}</Button>}
              />
            )}
          </div>
        ) : !card ? (
          <CardSheetSkeleton label={t("cards.sheet.loadingCard")} />
        ) : <>
        {open && decisionControls && (
          <RequestDecision
            controlsContainer={decisionControls}
            disabled={decisionDisabled}
            source={{ slug, board: boardId, kind: "card", id: card.id, title: card.title }}
          />
        )}
        <CardSheetHeader
          card={card}
          slug={slug}
          boardId={boardId}
          boardName={boardName}
          columnName={currentColumn?.name}
          titleId={fieldId("title")}
          canEdit={canEdit}
          title={title}
          cardType={cardType}
          priority={priority}
          status={status ? statusLabel(t, status) : ""}
          unmetBlockerCount={unmetBlockerCount}
          isFrozen={isFrozen}
          onTitleChange={(value) => editDraft("title", setTitle, value)}
          onShowParticipants={() => jumpTo("participants")}
          onShowDependencies={() => jumpTo("dependencies")}
          linkCopied={linkCopied}
          idCopied={idCopied}
          onCopyLink={copyCardLinkToClipboard}
          onCopyId={copyCardId}
          deleteDisabled={isFrozen || deleteCard.isPending}
          onDelete={() => { setDeleteError(null); setConfirmDelete(true); }}
        />
        <CardSectionTabs section={view.section} onSelect={selectSection} fieldId={fieldId} />
        <div ref={scrollBody} className="min-h-0 flex-1 overflow-y-auto px-[16px] pb-[24px] pt-[18px] sm:pl-[30px] sm:pr-[28px]" onClickCapture={handleCardLinkCapture}>
          {/* The description column and the margin of facts share a row when the sheet is wide
              enough to keep a reading measure; narrower, the margin stacks under the text. */}
          <section id={fieldId("card")} aria-labelledby={fieldId("tab-card")} role="tabpanel" tabIndex={0} hidden={view.section !== "card"} className="@container rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
            <div className="grid gap-y-[24px] @[40rem]:grid-cols-[minmax(0,1fr)_168px] @[40rem]:gap-x-[24px] @[56rem]:grid-cols-[minmax(0,1fr)_208px]">
              <div ref={editor} className="min-w-0">
                <div className="mb-[8px] flex min-h-[20px] items-baseline justify-between gap-[12px]">
                  <h3 className={sheetGroupHeading}>{t("cards.descriptionLabel")}</h3>
                  {canEdit && (
                    <button type="button" className={cn(sheetLink, "text-fine font-semibold max-sm:inline-flex max-sm:min-h-[44px] max-sm:items-center max-sm:text-body")} onClick={() => {
                      showFormatting();
                      editor.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
                    }}>
                      {t("common.edit")}
                    </button>
                  )}
                </div>
                {/* Cuaderno: the text a person wrote sits on the reading paper in the prose voice,
                    and stays there while it is edited. */}
                <div
                  ref={descriptionPaper}
                  // The paper's own rule keeps it legible against the sheet in the light theme, where
                  // the two creams sit close; while it is edited the edge rises to the control boundary.
                  // Drawn outside the paper: an inset ring would sit under the editing toolbar.
                  // With no description the editor's writing room collapses to its
                  // invitation until the person writes in it.
                  data-empty-description={descriptionIsBlank || undefined}
                  className={cn(
                    "rounded-[4px] bg-paper px-[11px] pb-[12px] pt-[10px] ring-1 ring-paper-rule transition-shadow duration-150 ease-out focus-within:ring-control",
                    descriptionIsBlank && "[&:not(:focus-within)_div:has(>.tiptap-editor)]:min-h-0",
                  )}
                  onPointerDownCapture={() => { pointerInEditor.current = true; }}
                  onPointerUp={() => {
                    pointerInEditor.current = false;
                    if (editor.current?.contains(document.activeElement)) showFormattingAfterPress();
                  }}
                  onPointerCancel={() => { pointerInEditor.current = false; }}
                  onFocusCapture={() => {
                    // Inserting controls during a drag would move the selected line under the pointer.
                    if (!pointerInEditor.current) showFormattingAfterPress();
                  }}
                  onKeyDownCapture={showFormatting}
                  // Focus moving between the paper's own parts mid-press (a diagram's button, then
                  // the editor) is still that press; only leaving the paper ends it.
                  onBlurCapture={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) pointerInEditor.current = false;
                  }}
                >
                  <Prose>
                    {/* The editor shows its invitation only while editable; read-only, a blank
                        description says so instead of leaving an empty strip of paper. */}
                    {descriptionIsBlank && !canEdit ? (
                      <p className="font-sans text-small text-muted-foreground">{t("cards.sheet.noDescription")}</p>
                    ) : null}
                    <RichTextEditor
                      showToolbar={view.formatting}
                      className="rounded-none border-0 bg-transparent"
                      toolbarClassName="-mx-[11px] -mt-[10px] mb-[6px] rounded-t-[4px] border-paper-rule bg-paper px-[8px]"
                      content={description}
                      onChange={(value) => editDraft("description", setDescription, value)}
                      placeholder={t("cards.sheet.descriptionInvitation")}
                      ariaLabel={t("cards.descriptionLabel")}
                      workspaceSlug={slug}
                      editable={canEdit}
                    />
                  </Prose>
                </div>
                {!compactViewport && (
                  <div className="mt-[12px] flex flex-wrap items-center gap-x-[16px] gap-y-[8px] text-small">
                    <div ref={setDecisionControls} className="contents" />
                    {isDirty && !isFrozen && isDetailLoaded ? (
                      <span className="text-ink-2">{t("cards.sheet.decisionNeedsSave")}</span>
                    ) : descriptionSelected && !decisionDisabled ? (
                      <span className="text-ink-2">{t("cards.sheet.selectionHint")}</span>
                    ) : null}
                  </div>
                )}
              </div>
              {/* The margin's own track starts at zero, so its groups can never grow past the
                  sheet's right padding however long a name or a title is. */}
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start [&>*+*]:mt-[16px] [&>*+*]:border-t [&>*+*]:border-border [&>*+*]:pt-[12px]">
                <CardSheetPeople
                  key={actionScope}
                  card={card}
                  slug={slug}
                  boardId={boardId}
                  canEdit={canEdit}
                  fieldId={fieldId}
                  groupRef={participants}
                />
                <CardSheetBlockers
                  slug={slug}
                  boardId={boardId}
                  dependencies={dependencies}
                  blocked={card.dependency_status === "blocked"}
                  onShowBlocked={() => jumpTo("blocked")}
                />
                <div role="group" aria-labelledby={fieldId("properties-heading")} className={sheetMarginGroup}>
                  <h3 id={fieldId("properties-heading")} className={cn(sheetGroupHeading, sheetMarginLabel)}>{t("cards.sheet.propertiesTitle")}</h3>
                  <div className="min-w-0">
                    <dl hidden={view.properties} className="grid grid-cols-[minmax(0,1fr)] gap-[6px] text-small">
                      <div className="flex min-w-0 flex-wrap gap-x-[8px]">
                        <dt className="text-ink-2">{t("cards.columnLabel")}</dt>
                        <dd className="min-w-0 text-foreground [overflow-wrap:anywhere]">{draftColumn?.name}</dd>
                      </div>
                      {dueDate ? (
                        <div className="flex flex-wrap gap-x-[8px]">
                          <dt className="text-ink-2">{t("cards.dueDateLabel")}</dt>
                          <dd className="text-foreground">
                            {overdue
                              ? <StatusLabel kind="overdue">{t("cards.sheet.overdueSince", { date: formatDueDate(dueDate) })}</StatusLabel>
                              : formatDueDate(dueDate)}
                          </dd>
                        </div>
                      ) : null}
                      {draftLabels.length > 0 ? (
                        <div className="flex flex-wrap gap-x-[8px]">
                          <dt className="text-ink-2">{t("cards.labelsLabel")}</dt>
                          <dd className="min-w-0 text-foreground [overflow-wrap:anywhere]">{draftLabels.join(" · ")}</dd>
                        </div>
                      ) : null}
                    </dl>
                    <fieldset id={fieldId("properties")} disabled={!canEdit} hidden={!view.properties} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-[12px] border-0 p-0">
                      <div className="grid gap-[4px]">
                        <label htmlFor={fieldId("type")} className="text-fine font-semibold text-ink-2">
                          {t("cards.typeLabel")}
                        </label>
                        <Select value={cardType} onValueChange={(v) => editDraft("card_type", setCardType, v as CardType)}>
                          <SelectTrigger id={fieldId("type")}>
                            <SelectValue>{t(`cards.types.${cardType}`)}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="task">{t("cards.types.task")}</SelectItem>
                            <SelectItem value="bug">{t("cards.types.bug")}</SelectItem>
                            <SelectItem value="feature">{t("cards.types.feature")}</SelectItem>
                            <SelectItem value="issue">{t("cards.types.issue")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="grid gap-[4px]">
                        <label htmlFor={fieldId("priority")} className="text-fine font-semibold text-ink-2">
                          {t("cards.priorityLabel")}
                        </label>
                        <Select value={priority} onValueChange={(v) => editDraft("priority", setPriority, v as Priority)}>
                          <SelectTrigger id={fieldId("priority")}>
                            <SelectValue>{priorityLabel(t, priority)}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="low">{t("cards.priorities.low")}</SelectItem>
                            <SelectItem value="medium">{t("cards.priorities.medium")}</SelectItem>
                            <SelectItem value="high">{t("cards.priorities.high")}</SelectItem>
                            <SelectItem value="urgent">{t("cards.priorities.urgent")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="grid gap-[4px]">
                        {/* The label stays pure text that names its field; the help is its own
                            stop beside it, never a control nested inside the label. */}
                        <div className="flex items-center gap-[6px]">
                          <label htmlFor={fieldId("dueDate")} className="text-fine font-semibold text-ink-2">
                            {t("cards.dueDateLabel")}
                          </label>
                          <RichTooltip i18nKey="kanban.dueDate" side="top">
                            <CircleHelp aria-hidden className="size-[14px] text-muted-foreground" />
                            <span className="sr-only">{t("cards.sheet.aboutDueDate")}</span>
                          </RichTooltip>
                        </div>
                        <Input
                          id={fieldId("dueDate")}
                          type="date"
                          value={dueDate}
                          onChange={(e) => editDraft("due_date", setDueDate, e.target.value)}
                        />
                      </div>
                      <div className="grid gap-[4px]">
                        <div className="flex items-center gap-[6px]">
                          <label htmlFor={fieldId("status")} className="text-fine font-semibold text-ink-2">
                            {t("cards.statusLabel")}
                          </label>
                          <RichTooltip i18nKey="kanban.status" side="top">
                            <CircleHelp aria-hidden className="size-[14px] text-muted-foreground" />
                            <span className="sr-only">{t("cards.sheet.aboutStatus")}</span>
                          </RichTooltip>
                        </div>
                        <Select value={status} onValueChange={(value) => editDraft("status", setStatus, value)}>
                          <SelectTrigger id={fieldId("status")}>
                            <SelectValue placeholder={t("common.none")}>
                              {statusLabel(t, status)}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="todo">{t("cards.statuses.todo")}</SelectItem>
                            <SelectItem value="in_progress">{t("cards.statuses.in_progress")}</SelectItem>
                            <SelectItem value="in_review">{t("cards.statuses.in_review")}</SelectItem>
                            <SelectItem value="done">{t("cards.statuses.done")}</SelectItem>
                            <SelectItem value="blocked">{t("cards.statuses.blocked")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="grid gap-[4px]">
                        <label htmlFor={fieldId("labels")} className="text-fine font-semibold text-ink-2">
                          {t("cards.labelsLabel")}
                        </label>
                        <Input
                          id={fieldId("labels")}
                          placeholder={t("cards.labelsPlaceholder")}
                          value={labelsText}
                          onChange={(e) => editDraft("labels", setLabelsText, e.target.value)}
                        />
                      </div>
                      <div className="grid gap-[4px]">
                        <label htmlFor={fieldId("column")} className="text-fine font-semibold text-ink-2">
                          {t("cards.columnLabel")}
                        </label>
                        <Select value={columnId} onValueChange={(value) => editDraft("column_id", setColumnId, value)}>
                          <SelectTrigger id={fieldId("column")} disabled={isFrozen}>
                            <SelectValue>
                              {columns.find((c) => c.id === columnId)?.name}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {columns.map((column) => (
                              <SelectItem key={column.id} value={column.id}>
                                {column.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </fieldset>
                    <button
                      type="button"
                      className={cn(sheetLink, "mt-[8px] text-small max-sm:inline-flex max-sm:min-h-[44px] max-sm:items-center")}
                      aria-expanded={view.properties}
                      aria-controls={fieldId("properties")}
                      onClick={() => setView((previous) => ({ ...previous, properties: !previous.properties }))}
                    >
                      {/* Open, it names its closing action, like the add-participant disclosure. */}
                      {t(view.properties ? "cards.sheet.closeProperties" : "cards.sheet.editProperties")}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>
          <section id={fieldId("related")} aria-labelledby={fieldId("tab-related")} role="tabpanel" tabIndex={0} hidden={view.section !== "related"} className={cn(sheetSections, "rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring")}>
            {view.section === "related" && <>
              <DependenciesSection card={card} slug={slug} boardId={boardId} columns={columns}
                isFrozen={isFrozen} upstreamHeadingRef={upstreamHeading} downstreamHeadingRef={downstreamHeading} />
              <div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-[12px] gap-y-[4px]">
                  <h3 className={sheetSectionTitle}>{t("cards.linkedNotesTitle")}</h3>
                  <button
                    type="button"
                    className={cn(sheetLink, "text-small max-sm:inline-flex max-sm:min-h-[44px] max-sm:items-center")}
                    disabled={isFrozen || updateNote.isPending}
                    onClick={() => {
                      setNoteLinkError(null);
                      setLinkNoteOpen(true);
                    }}
                  >
                    {t("agentic.card.linkNote")}
                  </button>
                </div>
                {/* Row-unlink failures happen with the picker closed — the
                    picker renders its own copy of this message while open. */}
                {noteLinkErrorMessage && !linkNoteOpen ? (
                  <p role="alert" className="mt-[8px] text-small">
                    <StatusLabel kind="failure">{noteLinkErrorMessage}</StatusLabel>
                  </p>
                ) : null}
                {sortedCardNotes.length > 0 ? (
                  <>
                    <RowList className="mt-[8px] border-t border-border">
                      {sortedCardNotes.map((note) => (
                        <Row key={note.id} className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] text-body">
                          {/* House rule: link the note to its element. A note
                              that records a pipeline verdict links to the
                              execution that produced it; otherwise to the board
                              notes page. */}
                          <EntityLink
                            {...(note.source_execution_id
                              ? { type: "execution", id: note.source_execution_id, slug }
                              : { type: "note", id: note.id, slug, boardId })}
                            className="flex min-w-0 items-center truncate font-semibold text-foreground hover:underline hover:decoration-control hover:underline-offset-4"
                          >
                            {note.title}
                          </EntityLink>
                          <span className="flex shrink-0 items-center gap-[6px] text-small tabular-nums text-muted-foreground">
                            <SheetWhen at={note.created_at} />
                            {/* Immutable kinds (review_verdict): the backend
                                403s any update, unlink included — offer no
                                affordance. */}
                            {isImmutableNoteKind(note.kind) ? null : (
                              <button
                                type="button"
                                className={cn(sheetIconButton, "sm:size-[28px]")}
                                aria-label={t("agentic.card.unlinkNote")}
                                disabled={isFrozen || updateNote.isPending}
                                onClick={() => setNoteCardLink(note.id, null)}
                              >
                                <Unlink aria-hidden className="size-[14px]" />
                              </button>
                            )}
                          </span>
                        </Row>
                      ))}
                    </RowList>
                    {(cardNotes?.length ?? 0) > sortedCardNotes.length ? (
                      <Link
                        to={`/${slug}/boards/${boardId}/notes`}
                        className={cn(sheetLink, "mt-[10px] inline-block text-small")}
                      >
                        {t("cards.viewAllNotes")}
                      </Link>
                    ) : null}
                  </>
                ) : (
                  <p className="mt-[6px] text-small text-muted-foreground">
                    {t("cards.linkedNotesEmpty")}
                  </p>
                )}
              </div>
              <CardSessionsSection slug={slug} boardId={boardId} cardId={card.id} jumpRequest={sessionsJump.request} />
            </>}
          </section>
          <section id={fieldId("execution")} aria-labelledby={fieldId("tab-execution")} role="tabpanel" tabIndex={0} hidden={view.section !== "execution"} className={cn(sheetSections, "rounded-[2px] text-body focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring")}>
            {/* Completion listens for external changes even while another tab owns focus. */}
            {open && <>
              <div className="grid gap-[8px]">
                <h3 className={sheetSectionTitle}>{t("cards.sheet.latestExecution")}</h3>
                {summaryId && (
                  <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[4px]">
                    <EntityLink type="execution" id={summaryId} slug={slug} className={cn(sheetLink, "font-semibold")}>
                      {latestExecution?.action || t(latestExecution ? "agentic.card.executionLink" : "cards.sheet.activeExecution")}
                    </EntityLink>
                    {latestExecution && (
                      <StatusLabel kind={executionLamp(latestExecution.status)} className="text-small">
                        {t(`agents.executionStatus.${latestExecution.status}`)}
                      </StatusLabel>
                    )}
                  </div>
                )}
                {!summaryId && historyLoaded && <p className="text-muted-foreground">{t("cards.sheet.noExecution")}</p>}
                {/* The section keeps its own heading, so these states sit in its flow at level 3. */}
                {historyUnavailable && !historyRetryable && (
                  <EmptyState
                    headingLevel={3}
                    className="py-0"
                    title={t("cards.sheet.historyUnavailableTitle")}
                    description={t("cards.sheet.historyUnavailable")}
                  />
                )}
                {!historyUnavailable && executionHistory.isPending && (
                  <SkeletonRegion label={t("cards.sheet.historyLoading")} className="grid gap-[8px]">
                    <Skeleton className="h-[16px] w-[220px]" />
                    <Skeleton className="h-[12px] w-[140px]" />
                  </SkeletonRegion>
                )}
                {historyRetryable && (
                  <EmptyState
                    variant="error"
                    headingLevel={3}
                    className="py-0"
                    title={t("cards.sheet.historyError")}
                    description={t("cards.sheet.historyErrorHint")}
                    onRetry={() => void executionHistory.refetch()}
                    retrying={executionHistory.isFetching}
                  />
                )}
              </div>
              <div className="grid gap-[6px]">
                <h3 className={sheetSectionTitle}>{t("agentic.card.participantsTitle")}</h3>
                {agentParticipants.length > 0 ? (
                  <RowList className="border-t border-border">
                    {agentParticipants.map((p) => (
                      <Row key={p.user_id} className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px]">
                        <span className="truncate text-foreground">{p.agent?.name ?? p.user.name}</span>
                        <span className="text-ink-2">{t(`cards.roles.${p.role}`)}</span>
                      </Row>
                    ))}
                  </RowList>
                ) : (
                  <p className="text-muted-foreground">{t("agentic.card.participantsEmpty")}</p>
                )}
              </div>
              <div className="grid gap-[6px]">
                <h3 className={sheetSectionTitle}>{t("agentic.card.latestReviewTitle")}</h3>
                {latestReview === "approve" ? (
                  <StatusLabel kind="done">{t("agentic.card.latestReviewApprove")}</StatusLabel>
                ) : latestReview === "request_changes" ? (
                  <StatusLabel kind="review">{t("agentic.card.latestReviewRequestChanges")}</StatusLabel>
                ) : (
                  <p className="text-muted-foreground">{t("agentic.card.latestReviewNone")}</p>
                )}
              </div>
              <div className="grid gap-[6px]">
                <h3 className={sheetSectionTitle}>{t("agentic.card.prTitle")}</h3>
                {prUrl ? (
                  <EntityLink
                    type="pr"
                    slug={slug}
                    externalUrl={prUrl}
                    className={cn(sheetLink, "justify-self-start break-all")}
                  >
                    {prUrl}
                  </EntityLink>
                ) : (
                  <p className="text-muted-foreground">{t("agentic.card.prNone")}</p>
                )}
                {card?.branch_name ? (
                  <div className="flex min-w-0 items-center gap-[8px] text-small">
                    <span className="text-ink-2">{t("agentic.card.branchLabel")}</span>
                    <code className="min-w-0 truncate rounded-[var(--radius-cap)] bg-surface-2 px-[6px] py-[1px] font-mono text-figure text-foreground">
                      {card.branch_name}
                    </code>
                    <button
                      type="button"
                      className={cn(sheetIconButton, "sm:size-[28px]")}
                      aria-label={t("agentic.card.copyBranch")}
                      onClick={copyBranchName}
                    >
                      {branchCopied ? (
                        <Check aria-hidden className="size-[14px] text-live" />
                      ) : (
                        <Copy aria-hidden className="size-[14px]" />
                      )}
                    </button>
                  </div>
                ) : null}
              </div>

              {!historyUnavailable && <StuckReasonsPanel reasons={stuckReasons} suppressed={isDoneColumn} />}

              {awaitingPromptStages.length > 0 ? (
                <div className="grid gap-[6px]">
                  <h3 className={sheetSectionTitle}>{t("agentic.card.awaitingPromptsTitle")}</h3>
                  <RowList className="border-t border-border">
                    {awaitingPromptStages.map(({ role, stage }) => (
                      <Row
                        key={`${role}\u0000${stage}`}
                        className="grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-[12px]"
                      >
                        <span className="font-data text-figure text-ink-2">{role}</span>
                        <span className="truncate text-foreground">{stage}</span>
                        <Link
                          to={`/${slug}/runner/pipeline?role=${encodeURIComponent(role)}&stage=${encodeURIComponent(stage)}`}
                          className={cn(sheetLink, "text-small")}
                        >
                          {t("agentic.card.awaitingPromptsAuthor")}
                        </Link>
                      </Row>
                    ))}
                  </RowList>
                </div>
              ) : null}

              <CardCompletionSection slug={slug} boardId={boardId} cardId={card.id} isFrozen={isFrozen} />
              <div className="grid gap-[6px]">
                <h3 className={sheetSectionTitle}>{t("agentic.card.executionsTitle")}</h3>
                {cardExecutions.length > 0 ? (
                  <RowList className="border-t border-border">
                    {cardExecutions.map((exec) => (
                      <Row
                        key={exec.id}
                        className="grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-[12px]"
                      >
                        <span className="flex min-w-0 items-baseline gap-x-[8px]">
                          <span className="truncate text-foreground">{exec.action}</span>
                          {exec.role ? <span className="shrink-0 font-data text-figure text-ink-2">{exec.role}</span> : null}
                        </span>
                        <span className="text-small tabular-nums text-muted-foreground">
                          <SheetWhen at={exec.started_at} />
                        </span>
                        <EntityLink
                          type="execution"
                          id={exec.id}
                          slug={slug}
                          className={cn(sheetLink, "text-small")}
                        >
                          {t("agentic.card.executionLink")}
                        </EntityLink>
                      </Row>
                    ))}
                  </RowList>
                ) : historyLoaded ? (
                  <p className="text-muted-foreground">{t("agentic.card.executionsEmpty")}</p>
                ) : null}
              </div>
            </>}
          </section>
        </div>
        <CardSheetFoot
          loaded={isDetailLoaded}
          saving={savingDraft || updateCard.isPending || moveCard.isPending}
          dirty={isDirty}
          saveErrorMessage={saveError !== null ? resolveApiErrorMessage(saveError, t, i18n) : null}
          updatedAt={card.updated_at}
          savedHere={ownSaveStamp !== null && ownSaveStamp === card.updated_at}
          saveLabel={saveLabel}
          saveDisabled={saveDisabled}
          isFrozen={isFrozen}
          onSave={handleSave}
          sessions={<LinkedSessionsJump kind="card" onJump={() => jumpTo("sessions")} />}
          decisionRef={compactViewport ? setDecisionControls : undefined}
        />
        </>}
      </SheetContent>

      <Dialog open={confirmDelete && card !== null && detailFailure === null} onOpenChange={setConfirmDelete}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("cards.delete.confirmTitle")}</DialogTitle>
            <DialogDescription>
              {t("cards.delete.confirmBody", { title: card?.title ?? "" })}
            </DialogDescription>
          </DialogHeader>
          {deleteError ? (
            <p role="alert" className="text-body">
              <StatusLabel kind="failure">{deleteError}</StatusLabel>
            </p>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setConfirmDelete(false)}
              disabled={deleteCard.isPending}
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              disabled={isFrozen || deleteCard.isPending}
            >
              {deleteCard.isPending ? t("common.saving") : t("cards.delete.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {card && !detailFailure ? (
        <CardNoteLinkPicker
          open={linkNoteOpen}
          onOpenChange={setLinkNoteOpen}
          notes={boardNotes ?? []}
          cardId={card.id}
          onSave={(noteId) => setNoteCardLink(noteId, card.id)}
          pending={updateNote.isPending}
          errorMessage={noteLinkErrorMessage}
        />
      ) : null}

      <UnsavedChangesPrompt
        open={guard.guardOpen}
        canSave={guard.canSave}
        onSave={guard.saveAndClose}
        onDiscard={guard.closeAnyway}
        onKeepEditing={guard.dismissGuard}
      />
    </Sheet>
  );
}

// Plain text or the editor's JSON document; a document of empty paragraphs is still blank.
function isBlankDescription(value: string): boolean {
  if (!value.trim()) return true;
  type DocNode = { type?: string; text?: string; content?: DocNode[] };
  const holdsContent = (node: DocNode): boolean => {
    if (node.type === "text") return !!node.text?.trim();
    if (node.type !== "doc" && node.type !== "paragraph") return true;
    return (node.content ?? []).some(holdsContent);
  };
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || (parsed as DocNode).type !== "doc") return false;
    return !holdsContent(parsed as DocNode);
  } catch {
    return false;
  }
}

// A move and a field update each answer with the card; the later answer is the card as saved.
function latestStamp(stamps: string[]): string | null {
  return stamps.reduce<string | null>(
    (latest, stamp) => (latest === null || Date.parse(stamp) > Date.parse(latest) ? stamp : latest),
    null,
  );
}

function localIsoDate(day: Date): string {
  const month = String(day.getMonth() + 1).padStart(2, "0");
  return `${day.getFullYear()}-${month}-${String(day.getDate()).padStart(2, "0")}`;
}

// A due date is a calendar day: read as UTC midnight it would show the 14th west of UTC,
// so it reaches the shared short-date helper as a local date.
function formatDueDate(isoDay: string): string {
  const [year, month, day] = isoDay.split("-").map(Number);
  if (!year || !month || !day) return isoDay;
  return formatShortDate(new Date(year, month - 1, day));
}

function executionLamp(status: ExecutionSummary["status"]): LampKind {
  if (status === "started" || status === "running") return "live";
  if (status === "completed") return "done";
  if (status === "failed") return "failure";
  return "idle";
}

/** Single-select picker over the board's notes; notes already linked to THIS
 *  card are excluded, notes linked elsewhere stay offered (relink allowed).
 *  Immutable kinds are excluded too — the backend 403s linking them. */
function CardNoteLinkPicker({
  open,
  onOpenChange,
  notes,
  cardId,
  onSave,
  pending,
  errorMessage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notes: Note[];
  cardId: string;
  onSave: (noteId: string) => void;
  pending: boolean;
  errorMessage: string | null;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [selectedNoteId, setSelectedNoteId] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const lowerQuery = query.trim().toLowerCase();
    return notes
      .filter((n) => n.card_id !== cardId)
      .filter((n) => !isImmutableNoteKind(n.kind))
      .filter((n) => !lowerQuery || n.title.toLowerCase().includes(lowerQuery))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [notes, cardId, query]);

  function handleOpenChange(next: boolean) {
    if (next) {
      setQuery("");
      setSelectedNoteId(null);
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("agentic.card.linkNote")}</DialogTitle>
          <DialogDescription>
            {t("agentic.card.notePickerDescription")}
          </DialogDescription>
        </DialogHeader>
        <Input
          placeholder={t("agentic.card.notePickerSearchPlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="max-h-[288px] overflow-y-auto">
          {candidates.length === 0 ? (
            <p className="px-[4px] py-[12px] text-body text-muted-foreground">
              {t("agentic.card.notePickerEmpty")}
            </p>
          ) : (
            <ul role="list" className="grid gap-[2px]">
              {candidates.map((note) => {
                const selected = selectedNoteId === note.id;
                return (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedNoteId(note.id)}
                      className={cn(
                        "flex min-h-[44px] w-full items-center gap-2 rounded-[var(--radius-cap)] border border-transparent px-3 text-left hover:border-control hover:bg-surface-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                        selected && "border-control bg-surface-1 font-semibold",
                      )}
                      aria-pressed={selected}
                    >
                      <span className="truncate text-body">{note.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {errorMessage ? (
          <p role="alert" className="text-body">
            <StatusLabel kind="failure">{errorMessage}</StatusLabel>
          </p>
        ) : null}
        <DialogFooter>
          {/* Cancel stays enabled while pending — a slow request must not
              trap the user in the dialog. */}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={() => selectedNoteId && onSave(selectedNoteId)}
            disabled={pending || !selectedNoteId}
          >
            {t("common.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
