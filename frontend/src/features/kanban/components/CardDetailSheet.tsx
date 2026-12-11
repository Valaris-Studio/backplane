// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { RequestDecision } from "@/features/resolution/DecisionRequest";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Check, ChevronDown, Copy, Unlink, X, UserPlus } from "lucide-react";
import {
  useUpdateCard,
  useAddParticipant,
  useDeleteCard,
  useRemoveParticipant,
} from "../api/use-cards";
import { useOptimisticCardMove } from "../hooks/use-optimistic-card-move";
import type { CardDetailFailure } from "../api/use-card-detail";
import { useMembers } from "@/features/members/api/use-members";
import { useCardExecutions } from "@/features/agents/hooks/useAgentMetrics";
import type { ExecutionSummary } from "@/features/agents/api/agents";
import { usePipelineConfig } from "@/features/agents/hooks/usePipelineConfig";
import { useNotes, useUpdateNote } from "@/features/notes/api/use-notes";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import { CardSheetHeader } from "./CardSheetHeader";
import { CardSectionTabs, type CardSection } from "./CardSectionTabs";
import { EntityLink } from "@/components/shared/EntityLink";
import { CardSessionsSection, LinkedSessionsJump, useLinkedSessionsJump } from "@/features/sessions/components/LinkedSessionsSection";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { UnsavedChangesPrompt } from "@/components/ui/unsaved-changes-prompt";
import { useUnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { useNavigationGuard } from "@/providers/NavigationGuardProvider";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RichTextEditor } from "@/components/shared/RichTextEditor";
import { FrozenActionTooltip } from "./FrozenActionTooltip";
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
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Card, CardType, Column, Priority } from "@/types/kanban";
import type { Note } from "@/types/note";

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
  const entry = useLocation().key;
  const sectionSlot = `card-section:${slug}/${boardId}/${card?.id}`;
  const scope = JSON.stringify([sectionSlot, entry, open, detailFailure]);
  const initialView = (): { scope: string; section: CardSection; properties: boolean; formatting: boolean } => ({
    scope, section: returnNavigation?.readView<CardSection>(sectionSlot) ?? "card",
    properties: false, formatting: false,
  });
  const [view, setView] = useState(initialView);
  if (view.scope !== scope) setView(initialView());
  const focusTarget = useRef<"participants" | "dependencies" | "sessions" | null>(null);
  const participants = useRef<HTMLDivElement>(null);
  const upstreamHeading = useRef<HTMLHeadingElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const pointerInEditor = useRef(false);
  function showFormatting() {
    if (!view.formatting && canEdit) setView((previous) => ({ ...previous, formatting: true }));
  }
  const scrollBody = useRef<HTMLDivElement>(null);
  function selectSection(section: CardSection) {
    returnNavigation?.writeView(sectionSlot, section);
    setView((previous) => ({ ...previous, section }));
  }
  function jumpTo(target: "participants" | "dependencies" | "sessions") {
    focusTarget.current = target;
    selectSection(target === "participants" ? "card" : "related");
    if (target === "participants") setView((previous) => ({ ...previous, properties: true }));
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
  const [newUserId, setNewUserId] = useState("");
  const [newRole, setNewRole] = useState("");
  // The add-participant button is an ephemeral commit trigger. After a
  // successful add we clear the two Selects; without this ref the browser
  // would drop focus to <body> on disable, breaking keyboard flow.
  const addParticipantButtonRef = useRef<HTMLButtonElement>(null);
  const updateCard = useUpdateCard(slug, boardId);
  const moveCard = useOptimisticCardMove(slug, boardId);
  const addParticipant = useAddParticipant(slug, boardId);
  const removeParticipant = useRemoveParticipant(slug, boardId);
  const deleteCard = useDeleteCard(slug, boardId);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [idCopied, setIdCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [branchCopied, setBranchCopied] = useState(false);
  const { data: members } = useMembers(slug);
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
    setNewUserId("");
    setNewRole("");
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
      setNewUserId("");
      setNewRole("");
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

  return (
    <Sheet open={open} onOpenChange={guard.handleOpenChange}>
      {/* overflow-hidden + p-0 hand scroll ownership to the inner body so the
          header and footer stay pinned regardless of how tall the form gets
          (the board behind can be scrolled arbitrarily far). */}
      <SheetContent
        side="right"
        className="gap-0 overflow-hidden p-0"
        closeClassName="right-3 top-3 z-20 h-8 w-8"
        // Structured metadata rows (status, priority, participants) stop being
        // readable below ~576px, so the floor sits above the note editor's.
        // 896px (56rem) matches the note editor — the two edit panels read as
        // one surface, and it is the sole width source now that the `!w-*`
        // pin is gone (it outranked the inline resize width and froze drag).
        resizable
        resizeStorageKey="card-detail"
        defaultWidth={896}
        minWidth={576}
        maxWidth={1440}
        resizeHandleLabel={t("common.resizePanel")}
      >
        <SheetTitle className="sr-only">{t("cards.editTitle")}</SheetTitle>

        {!card || detailFailure ? (
          <div className="flex-1 space-y-4 overflow-y-auto px-6 pb-6 pt-14">
            <p role={detailFailure ? "alert" : "status"} className="text-sm text-muted-foreground">
              {detailFailure === "unavailable" ? t("cards.deepLink.unavailable")
                : detailFailure === "transient" ? t("cards.deepLink.loadError")
                  : t("common.loading")}
            </p>
            <div className="flex flex-wrap gap-2">
              {detailFailure && onRetryDetail ? (
                <Button variant="outline" onClick={onRetryDetail} disabled={isDetailFetching} aria-busy={isDetailFetching}>
                  {t("cards.deepLink.retry")}
                </Button>
              ) : null}
              <Button variant="outline" onClick={guard.requestClose}>{t("common.close")}</Button>
            </div>
          </div>
        ) : <>
        <CardSheetHeader
          card={card}
          slug={slug}
          boardName={boardName}
          titleId={fieldId("title")}
          canEdit={canEdit}
          title={title}
          cardType={cardType}
          status={statusLabel(t, status) || currentColumn?.name || t("common.none")}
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
        <div ref={scrollBody} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5" onClickCapture={handleCardLinkCapture}>
          <section id={fieldId("card")} aria-labelledby={fieldId("tab-card")} role="tabpanel" tabIndex={0} hidden={view.section !== "card"} className="space-y-5">
            <div ref={editor}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t("cards.descriptionLabel")}</h3>
                {canEdit && (
                  <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => {
                    showFormatting();
                    editor.current?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
                  }}>
                    {t("common.edit")}
                  </button>
                )}
              </div>
              <div
                onPointerDownCapture={() => { pointerInEditor.current = true; }}
                onPointerUp={() => {
                  pointerInEditor.current = false;
                  if (editor.current?.contains(document.activeElement)) showFormatting();
                }}
                onPointerCancel={() => { pointerInEditor.current = false; }}
                onFocusCapture={() => {
                  // Inserting controls during a drag would move the selected line under the pointer.
                  if (!pointerInEditor.current) showFormatting();
                }}
                onKeyDownCapture={showFormatting}
                onBlurCapture={() => { pointerInEditor.current = false; }}
              >
                <RichTextEditor
                  showToolbar={view.formatting}
                  className="rounded-b-none"
                  content={description}
                  onChange={(value) => editDraft("description", setDescription, value)}
                  placeholder={t("cards.descriptionLabel")}
                  workspaceSlug={slug}
                  editable={canEdit}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-b-md border border-t-0 border-input bg-muted/30 px-3 py-2">
                <RequestDecision key={card.id} disabled={isFrozen || !isDetailLoaded || isDirty} source={{ slug, board: boardId, kind: "card", id: card.id, title: card.title }} />
              </div>
            </div>
            <button
              type="button"
              className="flex min-h-10 w-full items-center gap-2 border-t border-border pt-3 text-start text-sm font-semibold"
              aria-expanded={view.properties}
              aria-controls={fieldId("properties")}
              onClick={() => setView((previous) => ({ ...previous, properties: !previous.properties }))}
            >
              <ChevronDown aria-hidden className={cn("size-4 text-muted-foreground", !view.properties && "-rotate-90")} />
              {t("cards.sheet.properties")}
            </button>
            <fieldset id={fieldId("properties")} disabled={!canEdit} hidden={!view.properties} className="min-w-0 space-y-5 border-0 p-0">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label htmlFor={fieldId("type")} className="text-sm font-medium">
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
                <div className="space-y-2">
                  <label htmlFor={fieldId("priority")} className="text-sm font-medium">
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
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label htmlFor={fieldId("dueDate")} className="text-sm font-medium">
                    <RichTooltip i18nKey="kanban.dueDate" side="top">
                      <span>{t("cards.dueDateLabel")}</span>
                    </RichTooltip>
                  </label>
                  <Input
                    id={fieldId("dueDate")}
                    type="date"
                    value={dueDate}
                    onChange={(e) => editDraft("due_date", setDueDate, e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <label htmlFor={fieldId("status")} className="text-sm font-medium">
                    <RichTooltip i18nKey="kanban.status" side="top">
                      <span>{t("cards.statusLabel")}</span>
                    </RichTooltip>
                  </label>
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
              </div>
              <div className="space-y-2">
                <label htmlFor={fieldId("labels")} className="text-sm font-medium">
                  {t("cards.labelsLabel")}
                </label>
                <Input
                  id={fieldId("labels")}
                  placeholder={t("cards.labelsPlaceholder")}
                  value={labelsText}
                  onChange={(e) => editDraft("labels", setLabelsText, e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label htmlFor={fieldId("column")} className="text-sm font-medium">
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
              {/* Participants */}
              <div ref={participants} tabIndex={-1} className="space-y-3" role="group" aria-labelledby={fieldId("participants-label")}>
                <label id={fieldId("participants-label")} className="text-sm font-medium">
                  <RichTooltip i18nKey="kanban.participantRole" side="top">
                    <span>{t("cards.participants")}</span>
                  </RichTooltip>
                </label>

                {card?.participants && card.participants.length > 0 ? (
                  <div className="space-y-2">
                    {[...card.participants]
                      .sort((a, b) => (a.role === "hero" ? -1 : b.role === "hero" ? 1 : 0))
                      .map((p) => (
                        <div key={p.user_id} className="flex items-center justify-between rounded-md border border-border/75 px-3 py-2">
                          <div className="flex items-center gap-2">
                            <Avatar className="h-6 w-6">
                              {p.user.avatar_url ? (
                                <AvatarImage src={p.user.avatar_url} alt={p.user.name} />
                              ) : null}
                              <AvatarFallback className="text-[0.6rem]">
                                {p.user.name.split(" ").map((part) => part[0]).join("").toUpperCase().slice(0, 2)}
                              </AvatarFallback>
                            </Avatar>
                            <span className="text-sm">{p.user.name || p.user.email}</span>
                            <Badge variant="outline" className="text-[0.65rem]">
                              {t(`cards.roles.${p.role}`)}
                            </Badge>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            aria-label={t("a11y.card.removeParticipant")}
                            disabled={isFrozen}
                            onClick={() => {
                              if (!card) return;
                              removeParticipant.mutate({ cardId: card.id, userId: p.user_id });
                            }}
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        </div>
                      ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("cards.noParticipants")}</p>
                )}

                <div className="flex gap-2">
                  <Select value={newUserId} onValueChange={setNewUserId}>
                    <SelectTrigger
                      id={fieldId("participant-member")}
                      aria-label={t("cards.selectMember")}
                      className="flex-1"
                    >
                      <SelectValue placeholder={t("cards.selectMember")}>
                        {members?.find((m) => m.user_id === newUserId)?.name ||
                          members?.find((m) => m.user_id === newUserId)?.email}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {members
                        ?.filter((m) => !card?.participants?.some((p) => p.user_id === m.user_id))
                        .map((m) => (
                          <SelectItem key={m.user_id} value={m.user_id}>
                            {m.name || m.email}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Select value={newRole} onValueChange={setNewRole}>
                    <SelectTrigger
                      id={fieldId("participant-role")}
                      aria-label={t("cards.rolePlaceholder")}
                      className="w-32"
                    >
                      <SelectValue placeholder={t("cards.rolePlaceholder")}>
                        {t(`cards.roles.${newRole}`)}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="hero">{t("cards.roles.hero")}</SelectItem>
                      <SelectItem value="viewer">{t("cards.roles.viewer")}</SelectItem>
                      <SelectItem value="stakeholder">{t("cards.roles.stakeholder")}</SelectItem>
                      <SelectItem value="helper">{t("cards.roles.helper")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    ref={addParticipantButtonRef}
                    variant="outline"
                    size="icon"
                    aria-label={t("a11y.card.addParticipant")}
                    disabled={
                      !newUserId || !newRole || addParticipant.isPending || isFrozen
                    }
                    onClick={() => {
                      if (!card || !newUserId || !newRole) return;
                      addParticipant.mutate(
                        { cardId: card.id, user_id: newUserId, role: newRole },
                        {
                          onSuccess: () => {
                            setNewUserId("");
                            setNewRole("");
                            // Refocus the trigger so keyboard users stay anchored
                            // — disabling the button would otherwise drop focus
                            // to <body>.
                            addParticipantButtonRef.current?.focus();
                          },
                        },
                      );
                    }}
                  >
                    <UserPlus className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </fieldset>
          </section>
          <section id={fieldId("related")} aria-labelledby={fieldId("tab-related")} role="tabpanel" tabIndex={0} hidden={view.section !== "related"} className="space-y-5">
            {view.section === "related" && <>
              <DependenciesSection card={card} slug={slug} boardId={boardId} columns={columns}
                isFrozen={isFrozen} upstreamHeadingRef={upstreamHeading} />
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">{t("cards.linkedNotesTitle")}</h3>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    disabled={isFrozen || updateNote.isPending}
                    onClick={() => {
                      setNoteLinkError(null);
                      setLinkNoteOpen(true);
                    }}
                  >
                    {t("agentic.card.linkNote")}
                  </Button>
                </div>
                {/* Row-unlink failures happen with the picker closed — the
                    picker renders its own copy of this message while open. */}
                {noteLinkErrorMessage && !linkNoteOpen ? (
                  <p role="alert" className="text-xs text-destructive">
                    {noteLinkErrorMessage}
                  </p>
                ) : null}
                {sortedCardNotes.length > 0 ? (
                  <>
                    <ul className="space-y-1">
                      {sortedCardNotes.map((note) => (
                        <li
                          key={note.id}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          {/* House rule: link the note to its element. A note
                              that records a pipeline verdict links to the
                              execution that produced it; otherwise to the board
                              notes page. */}
                          <EntityLink
                            {...(note.source_execution_id
                              ? { type: "execution", id: note.source_execution_id, slug }
                              : { type: "note", id: note.id, slug, boardId })}
                            className="truncate text-primary hover:underline"
                          >
                            {note.title}
                          </EntityLink>
                          <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
                            {formatDate(note.created_at)}
                            {/* Immutable kinds (review_verdict): the backend
                                403s any update, unlink included — offer no
                                affordance. */}
                            {isImmutableNoteKind(note.kind) ? null : (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-5 w-5"
                                aria-label={t("agentic.card.unlinkNote")}
                                disabled={isFrozen || updateNote.isPending}
                                onClick={() => setNoteCardLink(note.id, null)}
                              >
                                <Unlink className="h-3 w-3" />
                              </Button>
                            )}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {(cardNotes?.length ?? 0) > sortedCardNotes.length ? (
                      <Link
                        to={`/${slug}/boards/${boardId}/notes`}
                        className="text-xs text-primary hover:underline"
                      >
                        {t("cards.viewAllNotes")}
                      </Link>
                    ) : null}
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("cards.linkedNotesEmpty")}
                  </p>
                )}
              </div>
              <CardSessionsSection slug={slug} boardId={boardId} cardId={card.id} jumpRequest={sessionsJump.request} />
            </>}
          </section>
          <section id={fieldId("execution")} aria-labelledby={fieldId("tab-execution")} role="tabpanel" tabIndex={0} hidden={view.section !== "execution"} className="space-y-5">
            {/* Completion listens for external changes even while another tab owns focus. */}
            {open && <>
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">{t("cards.sheet.latestExecution")}</h3>
                {summaryId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <EntityLink type="execution" id={summaryId} slug={slug} className="text-primary hover:underline">
                      {latestExecution?.action || t(latestExecution ? "agentic.card.executionLink" : "cards.sheet.activeExecution")}
                    </EntityLink>
                    {latestExecution && <span className="text-xs text-muted-foreground">{t(`agents.executionStatus.${latestExecution.status}`)}</span>}
                  </div>
                )}
                {!summaryId && historyLoaded && <p className="text-xs text-muted-foreground">{t("cards.sheet.noExecution")}</p>}
                {historyUnavailable && !historyRetryable && <p role="status" className="text-xs text-muted-foreground">{t("cards.sheet.historyUnavailable")}</p>}
                {!historyUnavailable && executionHistory.isPending && <p role="status" className="text-xs text-muted-foreground">{t("cards.sheet.historyLoading")}</p>}
                {historyRetryable && (
                  <div role="alert" className="flex flex-wrap items-center gap-2 text-xs">
                    {t("cards.sheet.historyError")}
                    <Button type="button" size="sm" variant="outline" disabled={executionHistory.isFetching} onClick={() => void executionHistory.refetch()}>
                      {t("cards.deepLink.retry")}
                    </Button>
                  </div>
                )}
              </div>
              {/* Agent participants */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("agentic.card.participantsTitle")}
                </h4>
                {agentParticipants.length > 0 ? (
                  <div className="space-y-2">
                    {agentParticipants.map((p) => (
                      <div
                        key={p.user_id}
                        className="flex items-center gap-2 rounded-md border border-border/75 px-3 py-2"
                      >
                        <span className="text-sm">{p.agent?.name ?? p.user.name}</span>
                        <Badge variant="outline" className="text-[0.65rem]">
                          {t(`cards.roles.${p.role}`)}
                        </Badge>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("agentic.card.participantsEmpty")}
                  </p>
                )}
              </div>

              {/* Latest review decision */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("agentic.card.latestReviewTitle")}
                </h4>
                {latestReview === "approve" ? (
                  <Badge variant="outline" className="text-xs">
                    {t("agentic.card.latestReviewApprove")}
                  </Badge>
                ) : latestReview === "request_changes" ? (
                  <Badge variant="outline" className="text-xs">
                    {t("agentic.card.latestReviewRequestChanges")}
                  </Badge>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("agentic.card.latestReviewNone")}
                  </p>
                )}
              </div>
              {/* Pull request */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("agentic.card.prTitle")}
                </h4>
                {prUrl ? (
                  // TODO UX-B.1: surface PR state (open/merged/closed). Blocked on backend
                  // PR status endpoint; today only the URL is available from card description.
                  <EntityLink
                    type="pr"
                    slug={slug}
                    externalUrl={prUrl}
                    className="text-sm text-primary hover:underline break-all"
                  >
                    {prUrl}
                  </EntityLink>
                ) : (
                  <p className="text-xs text-muted-foreground">{t("agentic.card.prNone")}</p>
                )}
                {card?.branch_name ? (
                  <div className="flex items-center gap-2 text-xs">
                    <span className="text-muted-foreground">{t("agentic.card.branchLabel")}</span>
                    <code className="min-w-0 truncate rounded bg-muted px-1.5 py-0.5 font-mono">
                      {card.branch_name}
                    </code>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-5 w-5 shrink-0"
                      aria-label={t("agentic.card.copyBranch")}
                      onClick={copyBranchName}
                    >
                      {branchCopied ? (
                        <Check className="h-3 w-3 text-[color:var(--color-success)]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </Button>
                  </div>
                ) : null}
              </div>

              {!historyUnavailable && <StuckReasonsPanel reasons={stuckReasons} suppressed={isDoneColumn} />}

              {awaitingPromptStages.length > 0 ? (
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {t("agentic.card.awaitingPromptsTitle")}
                  </h4>
                  <ul className="space-y-1">
                    {awaitingPromptStages.map(({ role, stage }) => (
                      <li
                        key={`${role}\u0000${stage}`}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Badge variant="outline" className="text-[0.6rem]">
                            {role}
                          </Badge>
                          <span className="truncate">{stage}</span>
                        </div>
                        <Link
                          to={`/${slug}/runner/pipeline?role=${encodeURIComponent(role)}&stage=${encodeURIComponent(stage)}`}
                          className="shrink-0 text-primary hover:underline"
                        >
                          {t("agentic.card.awaitingPromptsAuthor")}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <CardCompletionSection slug={slug} boardId={boardId} cardId={card.id} isFrozen={isFrozen} />
              {/* Execution history */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {t("agentic.card.executionsTitle")}
                </h4>
                {cardExecutions.length > 0 ? (
                  <ul className="space-y-1">
                    {cardExecutions.map((exec) => (
                      <li
                        key={exec.id}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="truncate">{exec.action}</span>
                          {exec.role ? (
                            <Badge variant="outline" className="text-[0.6rem]">
                              {exec.role}
                            </Badge>
                          ) : null}
                          <span className="text-muted-foreground shrink-0">
                            {formatDate(exec.started_at)}
                          </span>
                        </div>
                        <EntityLink
                          type="execution"
                          id={exec.id}
                          slug={slug}
                          className="shrink-0 text-primary hover:underline"
                        >
                          {t("agentic.card.executionLink")}
                        </EntityLink>
                      </li>
                    ))}
                  </ul>
                ) : historyLoaded ? (
                  <p className="text-xs text-muted-foreground">{t("agentic.card.executionsEmpty")}</p>
                ) : null}
              </div>
            </>}
          </section>
        </div>
        {saveError !== null ? <p role="alert" className="px-6 py-2 text-sm text-destructive">{resolveApiErrorMessage(saveError, t, i18n)}</p> : null}
        <SheetFooter className="flex-row flex-wrap items-center justify-between gap-2 border-t border-border/75 px-4 py-3 sm:justify-between sm:px-6">
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground" role="status">
            {!isDirty && <Check aria-hidden className="size-3.5 shrink-0" />}
            {isDetailLoaded ? t(isDirty ? "cards.sheet.unsaved" : "cards.sheet.saved") : t("common.loading")}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <LinkedSessionsJump kind="card" onJump={() => jumpTo("sessions")} />
            <FrozenActionTooltip frozen={isFrozen}>
              <Button onClick={handleSave} disabled={saveDisabled}>
                {saveLabel}
              </Button>
            </FrozenActionTooltip>
          </div>
        </SheetFooter>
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
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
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
        <div className="max-h-72 overflow-y-auto">
          {candidates.length === 0 ? (
            <p className="px-1 py-4 text-sm text-muted-foreground">
              {t("agentic.card.notePickerEmpty")}
            </p>
          ) : (
            <ul className="space-y-1">
              {candidates.map((note) => {
                const selected = selectedNoteId === note.id;
                return (
                  <li key={note.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedNoteId(note.id)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md border border-transparent px-3 py-2 text-left hover:border-border/75 hover:bg-muted/30",
                        selected && "border-primary/30 bg-primary/5",
                      )}
                      aria-pressed={selected}
                    >
                      <span className="truncate text-sm">{note.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {errorMessage ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage}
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
