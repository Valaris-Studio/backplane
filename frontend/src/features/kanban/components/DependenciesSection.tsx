// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { Info, Plus, X } from "lucide-react";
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
import {
  useBulkSetDependencies,
  useCardDependencies,
  useRemoveDependency,
} from "../api/use-dependencies";
import { buildCardLink } from "../utils/card-link";
import { resolveApiErrorMessage } from "@/lib/localized-errors";
import { cn } from "@/lib/utils";
import { Row, RowList, StatusLabel } from "@/components/signal";
import { sheetGroupHeading, sheetIconButton, sheetLink, sheetSectionTitle } from "./card-sheet/sheet-styles";
import type { Card, CardDependencyRead, Column } from "@/types/kanban";

interface Props {
  card: Card;
  slug: string;
  boardId: string;
  columns: Column[];
  isFrozen?: boolean;
  upstreamHeadingRef?: Ref<HTMLHeadingElement>;
  downstreamHeadingRef?: Ref<HTMLHeadingElement>;
}

function isDependencySatisfied(dep: CardDependencyRead): boolean {
  return dep.satisfied !== undefined ? dep.satisfied : dep.depends_on_column_type === "done";
}

export function DependenciesSection({ card, slug, boardId, columns, isFrozen = false, upstreamHeadingRef, downstreamHeadingRef }: Props) {
  const { t, i18n } = useTranslation();
  const { data } = useCardDependencies(slug, boardId, card.id);
  const dependsOn = data?.depends_on ?? [];
  const blocks = data?.blocks ?? [];

  const removeDependency = useRemoveDependency(slug, boardId);
  const [pendingRemoval, setPendingRemoval] =
    useState<CardDependencyRead | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mutationError, setMutationError] = useState<unknown>(null);
  const mutationErrorMessage =
    mutationError === null
      ? null
      : resolveApiErrorMessage(mutationError, t, i18n);

  function handleRemoveClick(dep: CardDependencyRead) {
    setMutationError(null);
    if (isDependencySatisfied(dep)) {
      setPendingRemoval(dep);
      return;
    }
    doRemove(dep);
  }

  function doRemove(dep: CardDependencyRead) {
    removeDependency.mutate(
      { cardId: card.id, dependsOnCardId: dep.depends_on_card_id },
      {
        onError: (err) => {
          setMutationError(err);
        },
        onSuccess: () => {
          setPendingRemoval(null);
        },
      },
    );
  }

  return (
    <div className="grid gap-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[6px]">
        <h3 className={sheetSectionTitle}>{t("kanban.dependencies.title")}</h3>
        <Button
          disabled={isFrozen}
          variant="outline"
          size="sm"
          className="h-[30px] max-sm:h-[44px]"
          onClick={() => {
            setMutationError(null);
            setPickerOpen(true);
          }}
          aria-label={t("kanban.dependencies.manageDependencies")}
        >
          <Plus aria-hidden className="size-[14px]" />
          {t("kanban.dependencies.addDependency")}
        </Button>
      </div>

      {/* While the picker is open its own alert owns the message; rendering
          it here too would leave a duplicate hidden behind the backdrop. */}
      {mutationErrorMessage && !pickerOpen ? (
        <p role="alert" className="text-small">
          <StatusLabel kind="failure">{mutationErrorMessage}</StatusLabel>
        </p>
      ) : null}

      <DependencyList
        headingRef={upstreamHeadingRef}
        heading={t("kanban.dependencies.dependsOnHeading", {
          count: dependsOn.length,
        })}
        empty={t("kanban.dependencies.emptyDependsOn")}
        items={dependsOn}
        slug={slug}
        boardId={boardId}
        onRemove={isFrozen ? undefined : handleRemoveClick}
        removable
      />

      <DependencyList
        headingRef={downstreamHeadingRef}
        heading={t("kanban.dependencies.blocksHeading", {
          count: blocks.length,
        })}
        empty={t("kanban.dependencies.emptyBlocks")}
        items={blocks}
        slug={slug}
        boardId={boardId}
        removable={false}
      />

      <DependencyPicker
        open={pickerOpen && !isFrozen}
        onOpenChange={(open) => {
          setPickerOpen(open);
          if (!open) setMutationError(null);
        }}
        card={card}
        columns={columns}
        slug={slug}
        boardId={boardId}
        currentDependsOnIds={dependsOn.map((d) => d.depends_on_card_id)}
        onError={setMutationError}
        errorMessage={mutationErrorMessage}
      />

      <RemoveSatisfiedConfirm
        open={pendingRemoval !== null && !isFrozen}
        onCancel={() => setPendingRemoval(null)}
        onConfirm={() => pendingRemoval && doRemove(pendingRemoval)}
        pending={removeDependency.isPending}
      />
    </div>
  );
}

function DependencyList({
  headingRef,
  heading,
  empty,
  items,
  slug,
  boardId,
  onRemove,
  removable,
}: {
  headingRef?: Ref<HTMLHeadingElement>;
  heading: string;
  empty: string;
  items: CardDependencyRead[];
  slug: string;
  boardId: string;
  onRemove?: (dep: CardDependencyRead) => void;
  removable: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-[6px]">
      <h4 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className={cn(sheetGroupHeading, "rounded-[2px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}>
        {heading}
      </h4>
      {items.length === 0 ? (
        <p className="text-small text-muted-foreground">{empty}</p>
      ) : (
        <RowList role="list" className="border-t border-border">
          {items.map((dep) => {
            const targetId = removable ? dep.depends_on_card_id : dep.card_id;
            const satisfied = isDependencySatisfied(dep);
            return (
              <Row
                key={`${dep.card_id}->${dep.depends_on_card_id}`}
                className="grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[12px] text-body"
              >
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-[10px] gap-y-[2px] py-[6px]">
                  <StatusLabel kind={satisfied ? "done" : "idle"} className="text-small">
                    {t(satisfied ? "cards.sheet.dependencyMet" : "cards.sheet.dependencyUnmet")}
                  </StatusLabel>
                  {/* Plain anchor (middle-click/new-tab friendly); a normal
                      left-click is intercepted by CardDetailSheet's card-link
                      capture handler and swaps the sheet in place. */}
                  <a
                    href={buildCardLink({ slug, boardId, cardId: targetId })}
                    className={cn(sheetLink, "min-w-0 truncate font-semibold no-underline hover:underline")}
                  >
                    {dep.depends_on_title ?? targetId}
                  </a>
                  {dep.depends_on_column_type ? (
                    <span className="font-data text-figure text-muted-foreground">{dep.depends_on_column_type}</span>
                  ) : null}
                </div>
                {removable && onRemove ? (
                  <button
                    type="button"
                    className={cn(sheetIconButton, "sm:size-[28px]")}
                    onClick={() => onRemove(dep)}
                    aria-label={t("kanban.dependencies.removeDependency")}
                  >
                    <X aria-hidden className="size-[14px]" />
                  </button>
                ) : !removable ? (
                  <RichTooltip
                    side="left"
                    summary={t("kanban.dependencies.removeBlockTooltip")}
                  >
                    <Info aria-hidden className="size-[14px] text-muted-foreground" />
                    <span className="sr-only">{t("kanban.dependencies.removeBlockTooltip")}</span>
                  </RichTooltip>
                ) : null}
              </Row>
            );
          })}
        </RowList>
      )}
    </div>
  );
}

function DependencyPicker({
  open,
  onOpenChange,
  card,
  columns,
  slug,
  boardId,
  currentDependsOnIds,
  onError,
  errorMessage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  card: Card;
  columns: Column[];
  slug: string;
  boardId: string;
  currentDependsOnIds: string[];
  onError: (error: unknown) => void;
  errorMessage: string | null;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(currentDependsOnIds),
  );
  const bulkSet = useBulkSetDependencies(slug, boardId);

  // Reset local selection whenever the picker opens against the latest set.
  // The dependency list could change while the picker is closed (WS event,
  // sibling-tab edit) — opening fresh avoids stale selections.
  const candidates = useMemo(() => {
    const all = columns.flatMap((col) =>
      col.cards.map((c) => ({ ...c, columnName: col.name })),
    );
    const lowerQuery = query.trim().toLowerCase();
    return all
      .filter((c) => c.id !== card.id)
      .filter((c) => {
        if (!lowerQuery) return true;
        return c.title.toLowerCase().includes(lowerQuery);
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [columns, card.id, query]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSave() {
    bulkSet.mutate(
      { cardId: card.id, dependsOnCardIds: [...selected] },
      {
        onSuccess: () => {
          onOpenChange(false);
          setQuery("");
        },
        onError,
      },
    );
  }

  function handleOpenChange(next: boolean) {
    if (next) {
      setSelected(new Set(currentDependsOnIds));
      setQuery("");
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("kanban.dependencies.manageDependencies")}</DialogTitle>
          <DialogDescription>
            {t("kanban.dependencies.title")}
          </DialogDescription>
        </DialogHeader>
        <Input
          placeholder={t("kanban.dependencies.pickerSearchPlaceholder")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoFocus
        />
        <div className="max-h-72 overflow-y-auto">
          {candidates.length === 0 ? (
            <p className="px-[4px] py-[12px] text-body text-muted-foreground">
              {t("kanban.dependencies.pickerEmpty")}
            </p>
          ) : (
            <ul role="list" className="grid gap-[2px]">
              {candidates.map((c) => {
                const checked = selected.has(c.id);
                return (
                  <li key={c.id}>
                    {/* Selection reads by weight plus a boundary, never by tint alone. */}
                    <button
                      type="button"
                      onClick={() => toggle(c.id)}
                      className={cn(
                        "flex min-h-[44px] w-full items-center justify-between gap-[12px] rounded-[var(--radius-cap)] border border-transparent px-[10px] text-left text-body hover:border-control hover:bg-surface-1 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                        checked && "border-control bg-surface-1 font-semibold",
                      )}
                      aria-pressed={checked}
                    >
                      <div className="flex min-w-0 items-center gap-[8px]">
                        <input
                          type="checkbox"
                          readOnly
                          checked={checked}
                          aria-hidden
                          className="size-[14px] shrink-0"
                        />
                        <span className="truncate">{c.title}</span>
                      </div>
                      <span className="shrink-0 text-small font-normal text-ink-2">{c.columnName}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        {errorMessage ? (
          <p role="alert" className="text-small">
            <StatusLabel kind="failure">{errorMessage}</StatusLabel>
          </p>
        ) : null}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={bulkSet.isPending}
          >
            {t("kanban.dependencies.pickerCancel")}
          </Button>
          <Button onClick={handleSave} disabled={bulkSet.isPending}>
            {bulkSet.isPending
              ? t("common.saving")
              : t("kanban.dependencies.pickerSave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RemoveSatisfiedConfirm({
  open,
  onCancel,
  onConfirm,
  pending,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  pending: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t("kanban.dependencies.removeDependency")}
          </DialogTitle>
          <DialogDescription>
            {t("kanban.dependencies.confirmRemoveSatisfied")}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={pending}
          >
            {pending
              ? t("common.saving")
              : t("kanban.dependencies.removeDependency")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
