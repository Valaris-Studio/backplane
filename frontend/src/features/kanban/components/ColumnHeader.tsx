// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Ellipsis, HelpCircle, Info, Pencil, ShieldCheck, Tag, Trash2 } from "lucide-react";
import { Figure } from "@/components/signal";
import { Button } from "@/components/ui/button";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { RichTooltip, useTooltipContent, type RichTooltipPanel } from "@/components/ui/rich-tooltip";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useWorkspaceConfig } from "@/features/agents/hooks/useWorkspaceConfig";
import { cn } from "@/lib/utils";
import type { ColumnType } from "@/types/kanban";
import { resolveDoneGate } from "../utils/done-gate";
import { ColumnHelpDialog } from "./ColumnHelpDialog";
import { ColumnSortDropdown } from "./ColumnSortDropdown";
import type { ColumnSortMode } from "../hooks/use-column-sort";

interface Props {
  name: string;
  columnType: ColumnType | null;
  cardCount: number;
  slug: string;
  // Counts coming from the board-level filter bar. When `visibleCount` differs
  // from `totalCount`, the badge renders "visible/total" so users see filters
  // are hiding cards from this column. Both default to `cardCount` if absent
  // (i.e. when the column is rendered outside the filtered context).
  visibleCount?: number;
  totalCount?: number;
  onRename: (name: string) => void;
  onTypeChange: (newType: ColumnType | null) => void;
  onDelete: () => void;
  sortMode: ColumnSortMode;
  onSortChange: (next: ColumnSortMode) => void;
  /** When true, the per-column sort dropdown is disabled — board-level sort wins. */
  sortDisabled?: boolean;
  /**
   * The board's `enforce_done_merge_gate` override, threaded down rather than
   * refetched — BoardView already holds the board detail. `null`/absent
   * inherits the workspace flag (see resolveDoneGate).
   */
  doneGateOverride?: boolean | null;
  // The keyboard and touch alternative to dragging the header. Absent at
  // either end of the board and on a frozen board.
  onMoveLeft?: () => void;
  onMoveRight?: () => void;
  /**
   * On a phone the head folds into the column picker's row: nothing is drawn
   * above the cards, and the sort and menu render into `foldedInto` once it is
   * mounted. Renaming and the type editor still open in the column.
   */
  folded?: boolean;
  foldedInto?: HTMLElement | null;
}

const COLUMN_TYPES: ColumnType[] = [
  "backlog",
  "active",
  "review",
  "done",
  "blocked",
];

// Sentinel used only inside the <Select>; the real value surfaced to callers is `null`.
const NONE_VALUE = "__none__";

function serializeType(value: ColumnType | null): string {
  return value ?? NONE_VALUE;
}

function deserializeType(value: string): ColumnType | null {
  return value === NONE_VALUE ? null : (value as ColumnType);
}

export function ColumnHeader({
  name,
  columnType,
  cardCount,
  slug,
  visibleCount,
  totalCount,
  onRename,
  onTypeChange,
  onDelete,
  sortMode,
  onSortChange,
  sortDisabled = false,
  doneGateOverride,
  onMoveLeft,
  onMoveRight,
  folded = false,
  foldedInto = null,
}: Props) {
  const { t } = useTranslation();
  const warningTooltip = useTooltipContent("columnTypeChangeWarning");
  const nameHelp = useTooltipContent("kanban.columnName");
  const countHelp = useTooltipContent("kanban.cardCount");
  const typeHelp = useTooltipContent("kanban.columnType");
  const gateHelp = useTooltipContent("kanban.doneGateEnforced");
  const { data: workspaceConfig } = useWorkspaceConfig(slug);
  const showDoneGateIndicator =
    columnType === "done" &&
    resolveDoneGate(
      doneGateOverride,
      workspaceConfig?.enforce_done_merge_gate,
    );

  const [renaming, setRenaming] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingType, setEditingType] = useState(false);
  const [nameDraft, setNameDraft] = useState(name);
  const [typeDraft, setTypeDraft] = useState<ColumnType | null>(columnType);

  function handleRenameSubmit() {
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== name) {
      onRename(trimmed);
    }
    setRenaming(false);
  }

  function enterTypeEditor() {
    setTypeDraft(columnType);
    setEditingType(true);
  }

  function cancelTypeEditor() {
    setEditingType(false);
    setTypeDraft(columnType);
  }

  function confirmTypeChange() {
    if (typeDraft !== columnType) {
      onTypeChange(typeDraft);
    }
    setEditingType(false);
  }

  // Document-level Escape cancels the type editor regardless of focus target
  // (Select options unmount on click, leaving focus on document.body — a div-scoped
  // onKeyDown would miss the key event).
  useEffect(() => {
    if (!editingType) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.stopPropagation();
        cancelTypeEditor();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingType, columnType]);

  function typeLabel(value: ColumnType | null): string {
    return value ? t(`columns.type.${value}`) : t("columns.typeNone");
  }

  function typeWord(value: ColumnType | null): string {
    return t(`kanban.board.column.type.${value ?? "none"}`);
  }

  if (renaming) {
    return (
      <div className="py-1">
        <Input
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={handleRenameSubmit}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleRenameSubmit();
            if (e.key === "Escape") setRenaming(false);
          }}
          autoFocus
          aria-label={t("columns.nameLabel")}
          className="h-[36px] font-display text-[15px] font-semibold"
        />
      </div>
    );
  }

  if (editingType) {
    const pendingChange =
      typeDraft !== columnType && cardCount > 0;
    return (
      <div
        className="flex flex-col gap-[8px] border-b border-border py-[8px]"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            confirmTypeChange();
          }
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="truncate font-display text-[15px] font-semibold text-foreground">
            {name}
          </span>
          <RichTooltip i18nKey="kanban.columnType" side="bottom">
            <HelpCircle
              aria-label={t("columns.typeLabel")}
              className="size-[16px] text-muted-foreground"
            />
          </RichTooltip>
        </div>
        <Select
          value={serializeType(typeDraft)}
          onValueChange={(raw) => setTypeDraft(deserializeType(raw))}
        >
          <SelectTrigger aria-label={t("columns.typeLabel")} className="h-[36px] w-full">
            <SelectValue>{typeLabel(typeDraft)}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE_VALUE}>{t("columns.typeNone")}</SelectItem>
            {COLUMN_TYPES.map((ct) => (
              <SelectItem key={ct} value={ct}>
                {t(`columns.type.${ct}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {pendingChange ? (
          <p
            role="note"
            className="flex items-start gap-2 text-xs leading-snug text-waiting"
          >
            {warningTooltip.summary}
          </p>
        ) : null}
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={cancelTypeEditor}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" onClick={confirmTypeChange}>
            {t("common.save")}
          </Button>
        </div>
      </div>
    );
  }

  // Deleting a column cascades to every card in it, permanently and with no
  // activity-log snapshot to restore from — so the count shown must be
  // `totalCount`, the unfiltered truth, never the filtered visible count.
  const destroyedCardCount = totalCount ?? cardCount;

  const isFiltered =
    visibleCount !== undefined && totalCount !== undefined && visibleCount !== totalCount;

  const headHelpSections = [
    { title: t("columns.typeLabel"), ...typeHelp },
    { title: t("kanban.board.list.headers.cards"), ...countHelp },
    ...(showDoneGateIndicator ? [{ title: t("columns.doneGateBadge"), ...gateHelp }] : []),
  ];
  // The name's documentation link is also the type's: offered once.
  const sectionHrefs = new Set(headHelpSections.flatMap((section) => section.links ?? []).map((link) => link.href));
  const headHelpPanel: RichTooltipPanel = {
    callouts: nameHelp.callouts,
    links: nameHelp.links?.filter((link) => !sectionHrefs.has(link.href)),
    sections: headHelpSections,
  };

  const deleteDialog = (
    <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("columns.delete.confirmTitle")}</DialogTitle>
          <DialogDescription>
            {t("columns.delete.confirmBody", {
              name,
              count: destroyedCardCount,
            })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => setConfirmDelete(false)}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="destructive"
            onClick={() => {
              onDelete();
              setConfirmDelete(false);
            }}
          >
            {t("columns.delete.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (folded) {
    // On a phone the picker row already shows the name, count and type; the
    // column's own controls join that row, at full touch size.
    return (
      <>
        {foldedInto
          ? createPortal(
              <span className="flex items-center" onPointerDown={(event) => event.stopPropagation()}>
                {showDoneGateIndicator ? (
                  <span
                    data-testid="column-done-gate-indicator"
                    role="img"
                    aria-label={t("columns.doneGateBadge")}
                    className="inline-grid size-[44px] place-items-center text-ink-2"
                  >
                    <ShieldCheck className="size-[16px]" aria-hidden />
                  </span>
                ) : null}
                <ColumnSortDropdown
                  value={sortMode}
                  onChange={onSortChange}
                  disabled={sortDisabled}
                  className="size-[44px]"
                />
                {renderMenu("size-[44px]", true)}
              </span>,
              foldedInto,
            )
          : null}
        {deleteDialog}
        <ColumnHelpDialog
          open={helpOpen}
          onOpenChange={(open) => {
            setHelpOpen(open);
            // The menu item that opened it is gone: closing hands focus back
            // to the column's ⋯ (ruling 29.4).
            if (!open) window.requestAnimationFrame(() => foldedInto?.querySelector<HTMLElement>("[data-column-actions]")?.focus());
          }}
          name={name}
          summary={nameHelp.summary}
          panel={headHelpPanel}
          slug={slug}
        />
      </>
    );
  }

  return (
    <>
    <div
      data-column-header
      // Pinned by structure, not position: the header is a flex sibling ABOVE
      // the column's ScrollArea, so it stays put while cards scroll, provided
      // the board is viewport-bound (see BoardLayout).
      className="flex h-[28px] items-center gap-[8px] pl-[2px]"
    >
      <div className="flex min-w-0 items-baseline gap-[8px]">
        <h2 className="min-w-0 truncate font-display text-[15px] font-semibold leading-[20px] text-foreground">
          {/* The head's one help stop (ruling 29.2): the name's tip, with the
              count, the type and the merge gate explained in its detail.
              Every box down to the name may shrink, so a long name ends in an
              ellipsis instead of a cut word when the count and type follow. */}
          <RichTooltip
            summary={nameHelp.summary}
            panel={headHelpPanel}
            side="bottom"
            className="min-w-0 max-w-full [&_*]:min-w-0 [&_*]:max-w-full"
          >
            <span className="block min-w-0 truncate">{name}</span>
          </RichTooltip>
        </h2>
        <span data-column-count className="inline-flex">
          <Figure className="text-figure text-ink-2">
            {isFiltered ? `${visibleCount}/${totalCount}` : cardCount}
          </Figure>
        </span>
        {isFiltered ? (
          <span className="sr-only">
            {t("kanban.board.column.countFiltered", { visible: visibleCount, total: totalCount })}
          </span>
        ) : null}
        <span className="whitespace-nowrap text-fine text-muted-foreground">
          <span className="sr-only">{t("columns.typeLabel")}: </span>
          {typeWord(columnType)}
        </span>
        {showDoneGateIndicator ? (
          // Icon-only: the label ("Merge required") wrapped in narrow columns.
          <span
            data-testid="column-done-gate-indicator"
            role="img"
            aria-label={t("columns.doneGateBadge")}
            className="inline-flex self-center text-ink-2"
          >
            <ShieldCheck className="size-[14px]" aria-hidden />
          </span>
        ) : null}
      </div>

      <div
        className="ml-auto flex shrink-0 items-center"
        // Sort and menu are pressed, not dragged: keep them from starting a
        // column drag.
        onPointerDown={(event) => event.stopPropagation()}
      >
        <ColumnSortDropdown
          value={sortMode}
          onChange={onSortChange}
          disabled={sortDisabled}
        />

        {renderMenu("size-[24px] pointer-coarse:size-[44px]")}
      </div>
    </div>
    {deleteDialog}
    </>
  );

  // `withAbout`: on a phone the head's help has no stop of its own, so the
  // menu opens with the way to it.
  function renderMenu(sizeClass: string, withAbout = false) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("kanban.board.column.actionsFor", { name })}
          data-column-actions
          className={cn(
            "inline-grid place-items-center rounded-[2px] text-ink-2 hover:bg-accent hover:text-foreground",
            sizeClass,
          )}
        >
          <Ellipsis className="size-[16px]" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {withAbout ? (
            <DropdownMenuItem onClick={() => setHelpOpen(true)}>
              <Info className="size-[16px]" />
              {t("kanban.board.column.about")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onClick={() => {
              setNameDraft(name);
              setRenaming(true);
            }}
          >
            <Pencil className="size-[16px]" />
            {t("common.rename")}
          </DropdownMenuItem>
          {onMoveLeft ? (
            <DropdownMenuItem onClick={onMoveLeft}>
              <ArrowLeft className="size-[16px]" />
              {t("kanban.board.column.moveLeft")}
            </DropdownMenuItem>
          ) : null}
          {onMoveRight ? (
            <DropdownMenuItem onClick={onMoveRight}>
              <ArrowRight className="size-[16px]" />
              {t("kanban.board.column.moveRight")}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={enterTypeEditor}>
            <Tag className="size-[16px]" />
            {t("columns.editType")}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => setConfirmDelete(true)}
            className="text-failure"
          >
            <Trash2 className="size-[16px]" />
            {t("common.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }
}
