// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { memo, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Bot, Check, Ellipsis, Hash, Info, Link2, Lock, Trash2 } from "lucide-react";
import { Lamp, StatusLabel } from "@/components/signal";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useCardHasSkippedExecution } from "@/features/agents/hooks/useAgentMetrics";
import { copyTextToClipboard } from "@/lib/clipboard";
import { formatExactDateTime, formatShortDate, formatWhen } from "@/lib/format";
import { extractPlainText } from "@/lib/text-utils";
import { cn } from "@/lib/utils";
import type { Card as CardType, CardParticipant, ColumnType, Priority } from "@/types/kanban";
import { useDeleteCard, useUpdateCard } from "../api/use-cards";
import { useBoardCardActions } from "../hooks/board-card-actions";
import { useDependencyHighlight } from "../hooks/use-dependency-highlight";
import { buildCardLink } from "../utils/card-link";
import { isCardOverdue, parseDueDate } from "../utils/card-signals";
import { keepFocusWhenCardLeaves } from "../utils/focus-after-removal";
import { priorityLabel } from "../utils/priority-label";
import { CardDependencyWords, CardPriorityLabel, CardTypeLabel } from "./CardFacets";

const PRIORITY_OPTIONS: Priority[] = ["urgent", "high", "medium", "low"];

// Compact rows keep only medium and above: on a dense board a glyph per card
// is noise, and a calm board should look calm.
const SILENT_PRIORITIES: Priority[] = ["none", "low"];

// The stuck-loop park label: the scheduler skips the card until a person removes it.
const NEEDS_ADVISOR = "needs-advisor";

// Long enough to recognise the card from a hover, short enough for a tooltip.
const DESCRIPTION_HINT_CHARS = 280;

// Compact rows carry the same signals as the full card, but each glyph costs
// vertical space it doesn't have, so nothing renders unless it's active.
export type CardDensity = "comfortable" | "compact";

interface Props {
  card: CardType;
  boardId: string;
  onClick: () => void;
  // Frozen board: the card's drag is disabled at the draggable. The sensor
  // list stays constant (see use-kanban-dnd), so this is what actually stops
  // a drag from activating.
  isFrozen?: boolean;
  // A rendering variant, NOT a separate component: keeping it inside the card
  // means `useSortable` and the memo boundary are shared by both densities. A
  // string literal keeps the prop memo-stable.
  density?: CardDensity;
  // The type of the column the card sits in: a blocked card in an active
  // column is a failure, and a card in a done column is never overdue.
  columnType?: ColumnType | null;
  // The card the sheet has open.
  isOpen?: boolean;
}

// The stretched title link: its ::after covers the whole card, so the card is
// one link to open, and the menu and execution link sit above it (z-10).
const TITLE_LINK =
  "outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-ring";

function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function isPlainActivation(event: MouseEvent<HTMLAnchorElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

function KanbanCardImpl({
  card,
  boardId,
  onClick,
  isFrozen = false,
  density = "comfortable",
  columnType = null,
  isOpen = false,
}: Props) {
  const { t } = useTranslation();
  const { slug = "" } = useParams();
  const hasSkipped = useCardHasSkippedExecution(slug, card.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { listeners, setNodeRef, transform, transition, isDragging, isSorting } = useSortable({
    id: card.id,
    data: { type: "card", ...card },
    disabled: isFrozen,
  });
  const { highlightedIds, setHoveredCard } = useDependencyHighlight();
  const isLinkHighlighted = highlightedIds.has(card.id);
  const hasDependencies = (card.depends_on_count ?? 0) > 0 || (card.blocks_count ?? 0) > 0;
  const isAgentActive = (card.agent_presence ?? "none") === "active";
  const overdue = isCardOverdue(card, columnType === "done");
  const href = buildCardLink({ slug, boardId, cardId: card.id });

  const style = {
    transform: CSS.Translate.toString(transform) ?? undefined,
    transition: isDragging ? "none" : transition,
  };

  function openFromClick(event: MouseEvent<HTMLAnchorElement>) {
    if (!isPlainActivation(event)) return;
    event.preventDefault();
    onClick();
  }

  function openFromKey(event: KeyboardEvent<HTMLAnchorElement>) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onClick();
  }

  const titleLinkProps = {
    href,
    "data-card-title-link": true,
    // Native link dragging would fight the card's own pointer drag.
    draggable: false,
    onClick: openFromClick,
    onKeyDown: openFromKey,
    // Compact cuts the title to one line, so its hover shows the whole title;
    // the comfortable card shows the title in full and hints the description.
    title:
      density === "compact"
        ? card.title
        : card.description
          ? extractPlainText(card.description, DESCRIPTION_HINT_CHARS) || undefined
          : undefined,
  };

  const rootProps = {
    ref: setNodeRef,
    style,
    "data-card-root": true,
    "data-card-id": card.id,
    "data-agent-active": isAgentActive ? "true" : undefined,
    "data-overdue": overdue ? "true" : undefined,
    "data-open": isOpen ? "true" : undefined,
    // dnd-kit withholds the pointer listeners from a disabled draggable.
    "data-drag-disabled": listeners ? undefined : "true",
    ...listeners,
    onMouseEnter: () => setHoveredCard(card.id, hasDependencies),
    onMouseLeave: () => setHoveredCard(null, false),
  };

  const surface = cn(
    "relative rounded-[4px] bg-card ring-1 ring-inset ring-border",
    isFrozen ? "cursor-default" : "cursor-grab active:cursor-grabbing",
    // A board-wide drag displaces every sibling each frame; transitioning
    // their rings then would repaint every card per frame.
    isSorting ? "transition-none" : "transition-[box-shadow,opacity] duration-150 ease-out",
    "hover:ring-control",
    isDragging && "z-50 opacity-0",
    // Cards linked to the hovered one: a boundary, not a hue.
    isLinkHighlighted && "ring-control",
    isOpen && "ring-2 ring-primary",
  );

  const menu = (
    <CardMenu
      card={card}
      boardId={boardId}
      slug={slug}
      isFrozen={isFrozen}
      onRequestDelete={() => setConfirmDelete(true)}
    />
  );

  const deleteDialog = (
    <DeleteCardDialog
      card={card}
      boardId={boardId}
      slug={slug}
      open={confirmDelete}
      onOpenChange={setConfirmDelete}
    />
  );

  if (density === "compact") {
    return (
      <>
        <div
          {...rootProps}
          data-density="compact"
          className={cn(surface, "flex h-[32px] items-center gap-[8px] pl-[8px] pr-[4px] text-xs")}
        >
          <CompactTypeGlyph card={card} />
          {SILENT_PRIORITIES.includes(card.priority) ? null : (
            <span
              data-compact-priority
              role="img"
              aria-label={priorityLabel(t, card.priority)}
              className="inline-flex shrink-0"
            >
              <CardPriorityLabel priority={card.priority} className="[&>span]:sr-only" />
            </span>
          )}
          <a {...titleLinkProps} className={cn(TITLE_LINK, "min-w-0 flex-1 truncate font-semibold text-foreground")}>
            {card.title}
          </a>
          <span className="relative z-10 flex shrink-0 items-center gap-[6px]">
            {isAgentActive ? <ExecutionLink card={card} slug={slug} compact /> : null}
            {card.has_pending_approval ? (
              <span data-compact-approval role="img" aria-label={t("kanban.board.card.approvalPending")}>
                <Lamp kind="waiting" />
              </span>
            ) : null}
            {card.dependency_status === "blocked" ? (
              <Lock
                data-compact-dependency
                role="img"
                aria-label={t("kanban.dependencies.chipAriaBlocked", { count: card.depends_on_count ?? 0 })}
                className="size-[14px] text-ink-2"
              />
            ) : null}
            {card.due_date ? (
              <span
                data-compact-due
                className={cn(
                  "inline-flex items-center gap-[4px] tabular-nums",
                  overdue ? "font-semibold text-failure" : "text-muted-foreground",
                )}
              >
                {overdue ? <Lamp kind="overdue" /> : null}
                {formatShortDate(parseDueDate(card.due_date))}
              </span>
            ) : null}
            <CompactParticipants participants={card.participants ?? []} />
            {menu}
          </span>
        </div>
        {deleteDialog}
      </>
    );
  }

  const labels = (card.labels ?? []).filter((label) => label !== NEEDS_ADVISOR);
  const needsAdvisor = (card.labels ?? []).includes(NEEDS_ADVISOR);
  const hero = card.participants?.find((p) => p.role === "hero");
  const otherParticipants = (card.participants?.length ?? 0) - (hero ? 1 : 0);
  const hasDependencyWords =
    card.dependency_status === "blocked" ||
    (card.dependency_status === "unblocked" && (card.depends_on_count ?? 0) > 0) ||
    (card.blocks_count ?? 0) > 0;

  const stateItems = [
    (card.agent_presence ?? "none") !== "none" ? <AgentPresenceWords key="agent" card={card} slug={slug} /> : null,
    card.has_pending_approval ? (
      <StatusLabel key="approval" kind="waiting" className="text-xs">
        {t("kanban.board.card.approvalPending")}
      </StatusLabel>
    ) : null,
    hasSkipped ? (
      <span key="skipped" className="inline-flex items-center gap-[2px]">
        <StatusLabel kind="waiting" className="text-xs">
          {t("kanban.board.card.skipped")}
        </StatusLabel>
        {/* Above the stretched title link, and not a drag handle: the
            explanation (with its way to the prompt configuration) opens here. */}
        <span className="relative z-10 inline-flex" onPointerDown={stopDragStart}>
          <RichTooltip i18nKey="kanban.skippedExecution" side="top">
            <span className="inline-grid size-[20px] place-items-center text-ink-2 pointer-coarse:size-[44px]">
              <Info aria-hidden className="size-[14px]" />
              <span className="sr-only">{t("kanban.board.card.skippedHelp")}</span>
            </span>
          </RichTooltip>
        </span>
      </span>
    ) : null,
    needsAdvisor ? (
      <span key="advisor" data-testid="needs-advisor-pill">
        <StatusLabel kind="waiting" className="text-xs">
          {NEEDS_ADVISOR}
        </StatusLabel>
      </span>
    ) : null,
    hasDependencyWords ? (
      <CardDependencyWords key="dependencies" card={card} inActiveColumn={columnType === "active"} />
    ) : null,
    card.due_date ? <DueWords key="due" dueDate={card.due_date} overdue={overdue} /> : null,
  ].filter((item) => item !== null);
  const showStateLine = stateItems.length > 0;

  return (
    <>
      <article {...rootProps} className={cn(surface, "grid gap-[3px] px-[10px] pb-[8px] pt-[7px]")}>
        <div className="flex h-[20px] items-center gap-[12px] text-xs font-medium text-ink-2">
          <CardTypeLabel type={card.card_type} />
          <CardPriorityLabel priority={card.priority} />
          <span className="relative z-10 -mr-[4px] ml-auto flex">{menu}</span>
        </div>
        <a
          {...titleLinkProps}
          className={cn(TITLE_LINK, "text-[13.5px] font-semibold leading-[18px] text-foreground [overflow-wrap:anywhere]")}
        >
          {card.title}
        </a>
        {showStateLine ? (
          <div data-card-state className="flex flex-wrap items-center gap-x-[12px] gap-y-[2px] text-xs">
            {stateItems}
          </div>
        ) : null}
        {labels.length > 0 || hero ? (
          <div className="flex min-h-[18px] items-end gap-[8px]">
            <span className="min-w-0 flex-1 text-xs leading-[16px] text-muted-foreground [overflow-wrap:anywhere]">
              {labels.join(" · ")}
            </span>
            {hero ? <HeroAvatar hero={hero} others={otherParticipants} /> : null}
          </div>
        ) : null}
      </article>
      {deleteDialog}
    </>
  );
}

// The memoization boundary that keeps a drag cheap: dnd-kit's DndContext and
// SortableContext values change on EVERY pointer move, so without this every
// mounted card re-renders per frame and the cost scales with board size. Its
// correctness rests entirely on prop identity: `card` comes straight from the
// query cache (new object only when the card actually changed) and `onClick`
// must be a stable per-card callback (see KanbanColumn's handler map). An
// inline arrow at any callsite silently disables it.
export const KanbanCard = memo(KanbanCardImpl);

function CompactTypeGlyph({ card }: { card: CardType }) {
  const { t } = useTranslation();
  return (
    <span
      data-compact-type
      role="img"
      aria-label={t(`cards.types.${card.card_type}`, { defaultValue: card.card_type })}
      className="inline-flex shrink-0 text-ink-2"
    >
      <CardTypeLabel type={card.card_type} className="[&>span]:sr-only" />
    </span>
  );
}

function DueWords({ dueDate, overdue }: { dueDate: string; overdue: boolean }) {
  const { t } = useTranslation();
  const date = formatShortDate(parseDueDate(dueDate));
  if (overdue) {
    return (
      <StatusLabel kind="overdue" className="text-xs">
        {t("kanban.board.card.overdueSince", { date })}
      </StatusLabel>
    );
  }
  return <span className="text-xs text-muted-foreground">{t("kanban.board.card.dueOn", { date })}</span>;
}

function HeroAvatar({ hero, others }: { hero: CardParticipant; others: number }) {
  const { t } = useTranslation();
  return (
    <span className="flex shrink-0 items-center gap-[4px]" title={t("kanban.board.card.lead", { name: hero.user.name })}>
      <Avatar className="h-[24px] w-[24px]">
        {hero.user.avatar_url ? <AvatarImage src={hero.user.avatar_url} alt={hero.user.name} /> : null}
        <AvatarFallback className="text-xs font-bold">{initialsOf(hero.user.name)}</AvatarFallback>
      </Avatar>
      {others > 0 ? (
        <span className="font-data text-xs text-muted-foreground">
          {t("kanban.board.card.moreParticipants", { count: others })}
        </span>
      ) : null}
    </span>
  );
}

// One avatar carries "who holds this"; everyone else collapses into +N.
function CompactParticipants({ participants }: { participants: CardParticipant[] }) {
  const holder = participants.find((p) => p.role === "hero") ?? participants[0];
  if (!holder) return null;
  const overflow = participants.length - 1;
  return (
    <span className="flex shrink-0 items-center gap-[4px]">
      <Avatar data-compact-avatar className="h-[20px] w-[20px]" title={holder.user.name}>
        {holder.user.avatar_url ? <AvatarImage src={holder.user.avatar_url} alt={holder.user.name} /> : null}
        {/* One initial: two would need type below the 12px floor at this size. */}
        <AvatarFallback className="text-fine font-bold">{initialsOf(holder.user.name).slice(0, 1)}</AvatarFallback>
      </Avatar>
      {overflow > 0 ? <span className="font-data text-xs text-muted-foreground">+{overflow}</span> : null}
    </span>
  );
}

// Runner presence in words. State is derived server-side (see backend
// `attach_agent_presence`); the card only chooses how to say it.
function AgentPresenceWords({ card, slug }: { card: CardType; slug: string }) {
  const { t } = useTranslation();
  const presence = card.agent_presence ?? "none";
  if (presence === "none") return null;
  if (presence === "active") return <ExecutionLink card={card} slug={slug} />;
  if (presence === "suspended") {
    return (
      <StatusLabel kind="waiting" className="text-xs">
        {t("kanban.board.card.agentSuspended")}
      </StatusLabel>
    );
  }
  const words =
    presence === "touched"
      ? t("kanban.board.card.agentTouched", {
          when: card.last_agent_activity_at ? formatWhen(card.last_agent_activity_at) : "",
        }).trim()
      : t("kanban.board.card.agentEligible");
  return (
    <span
      data-agent-presence={presence}
      className="inline-flex items-center gap-[6px] text-xs text-muted-foreground"
      title={card.last_agent_activity_at ? formatExactDateTime(card.last_agent_activity_at) : undefined}
    >
      <Bot aria-hidden className="size-[14px] shrink-0" />
      {words}
    </span>
  );
}

function ExecutionLink({ card, slug, compact = false }: { card: CardType; slug: string; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <RichTooltip i18nKey="kanban.runnerBadge.active" side="top" avoidCollisions className="z-10">
      <Link
        to={
          card.active_execution_id
            ? `/${slug}/runner/executions/${card.active_execution_id}`
            : `/${slug}/runner/overview`
        }
        aria-label={compact ? t("cards.agentPresence.activeAria") : undefined}
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        className="relative z-10 inline-flex rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {compact ? (
          <Lamp kind="live" />
        ) : (
          <StatusLabel kind="live" className="text-xs underline-offset-4 hover:underline">
            {t("kanban.board.card.executing")}
          </StatusLabel>
        )}
      </Link>
    </RichTooltip>
  );
}

function stopDragStart(event: PointerEvent | MouseEvent) {
  event.stopPropagation();
}

function CardMenu({
  card,
  boardId,
  slug,
  isFrozen,
  onRequestDelete,
}: {
  card: CardType;
  boardId: string;
  slug: string;
  isFrozen: boolean;
  onRequestDelete: () => void;
}) {
  const { t } = useTranslation();
  return (
    // Keeps a press on the menu from starting a card drag.
    <span onPointerDown={stopDragStart} onMouseDown={stopDragStart} className="inline-flex">
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("kanban.board.card.actionsFor", { title: card.title })}
          // 44px on touch at every density: on a phone this menu is one of the
          // two ways to move a card to another column.
          className="inline-grid size-[24px] place-items-center rounded-[2px] text-ink-2 hover:bg-accent hover:text-foreground pointer-coarse:size-[44px]"
        >
          <Ellipsis aria-hidden className="size-[16px]" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {/* Its own component so the menu's t() calls and the column list
              run only while the menu is open. */}
          <CardMenuBody
            card={card}
            boardId={boardId}
            slug={slug}
            isFrozen={isFrozen}
            onRequestDelete={onRequestDelete}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

function CardMenuBody({
  card,
  boardId,
  slug,
  isFrozen,
  onRequestDelete,
}: {
  card: CardType;
  boardId: string;
  slug: string;
  isFrozen: boolean;
  onRequestDelete: () => void;
}) {
  const { t } = useTranslation();
  const updateCard = useUpdateCard(slug, boardId);
  const boardActions = useBoardCardActions();
  const [linkCopied, setLinkCopied] = useState(false);
  const [idCopied, setIdCopied] = useState(false);
  const columns = boardActions
    ? [...boardActions.columns].sort((a, b) => a.position - b.position)
    : [];

  function copyCardLink() {
    const url = `${window.location.origin}${buildCardLink({ slug, boardId, cardId: card.id })}`;
    void copyTextToClipboard(url).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1500);
    });
  }

  function copyCardId() {
    void copyTextToClipboard(card.id).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setIdCopied(true);
      window.setTimeout(() => setIdCopied(false), 1500);
    });
  }

  return (
    <>
      <DropdownMenuItem onClick={copyCardLink} closeOnClick={false}>
        {linkCopied ? <Check aria-hidden className="size-[16px] text-live" /> : <Link2 aria-hidden className="size-[16px]" />}
        {linkCopied ? t("cards.actions.linkCopied") : t("cards.actions.copyLink")}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={copyCardId} closeOnClick={false}>
        {idCopied ? <Check aria-hidden className="size-[16px] text-live" /> : <Hash aria-hidden className="size-[16px]" />}
        {idCopied ? t("cards.actions.idCopied") : t("cards.actions.copyId")}
      </DropdownMenuItem>

      {boardActions && columns.length > 1 ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{t("kanban.board.card.moveTo")}</DropdownMenuLabel>
          {/* A frozen board moves nothing: say so instead of offering
              destinations that would do nothing. */}
          {isFrozen ? (
            <p className="px-[10px] pb-[6px] text-small text-muted-foreground">{t("kanban.frozen.actionDisabled")}</p>
          ) : columns.map((column) => {
            const isCurrent = column.id === card.column_id;
            return (
              <DropdownMenuItem
                key={column.id}
                aria-disabled={isCurrent || undefined}
                onClick={() => {
                  if (!isCurrent) boardActions.moveCardToColumn(card, column.id);
                }}
                className={cn(isCurrent && "font-semibold text-muted-foreground")}
              >
                {isCurrent ? t("kanban.board.card.currentColumn", { name: column.name }) : column.name}
              </DropdownMenuItem>
            );
          })}
        </>
      ) : null}

      <DropdownMenuSeparator />
      <DropdownMenuLabel>{t("cards.actions.changePriority")}</DropdownMenuLabel>
      {PRIORITY_OPTIONS.map((priority) => (
        <DropdownMenuItem
          key={priority}
          onClick={() => {
            if (priority !== card.priority) updateCard.mutate({ cardId: card.id, priority });
          }}
          className={cn(priority === card.priority && "font-semibold")}
        >
          {/* In a list of choices weight means "selected", so urgent goes unweighted here. */}
          <CardPriorityLabel priority={priority} emphasizeUrgent={false} />
          {priority === card.priority ? <Check aria-hidden className="ml-auto size-[16px] text-muted-foreground" /> : null}
        </DropdownMenuItem>
      ))}

      <DropdownMenuSeparator />
      <DropdownMenuItem onClick={onRequestDelete} className="text-failure focus-visible:text-failure">
        <Trash2 aria-hidden className="size-[16px]" />
        {t("cards.actions.delete")}
      </DropdownMenuItem>
    </>
  );
}

function DeleteCardDialog({
  card,
  boardId,
  slug,
  open,
  onOpenChange,
}: {
  card: CardType;
  boardId: string;
  slug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const deleteCard = useDeleteCard(slug, boardId);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setDeleteError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("cards.delete.confirmTitle")}</DialogTitle>
          <DialogDescription>{t("cards.delete.confirmBody", { title: card.title })}</DialogDescription>
        </DialogHeader>
        {deleteError ? (
          <p role="alert" className="text-small text-failure">
            {deleteError}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={deleteCard.isPending}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              setDeleteError(null);
              keepFocusWhenCardLeaves(card.id);
              deleteCard.mutate(card.id, {
                onSuccess: () => onOpenChange(false),
                onError: () => setDeleteError(t("cards.delete.error")),
              });
            }}
            disabled={deleteCard.isPending}
          >
            {deleteCard.isPending ? t("common.saving") : t("cards.delete.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
