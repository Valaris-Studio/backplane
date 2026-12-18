// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, type ReactNode } from "react";
import { useTableOverflow } from "@/hooks/use-table-overflow";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp } from "lucide-react";
import { RecencyTrackScale } from "@/components/signal";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { Workspace } from "@/types/workspace";
import type { SortDirection, WorkspaceSortMode } from "../hooks/use-workspace-sort";
import "./workspace-directory.css";
import { WorkspaceDirectoryRow, type DirectoryPreview } from "./WorkspaceDirectoryRow";

const SKELETON_ROW_COUNT = 8;
const COLUMN_COUNT = 5;
// The narrowest directory has three visible cells. Larger spans create
// anonymous columns in fixed-layout tables when the other cells are hidden.
const COMPACT_COLUMN_COUNT = 3;

interface SortState {
  sortMode: WorkspaceSortMode;
  sortDirection: SortDirection;
  onPress: (mode: WorkspaceSortMode) => void;
}

interface SortHeaderProps extends SortState {
  mode: WorkspaceSortMode;
  label: string;
  alignEnd?: boolean;
  className?: string;
}

function ariaSort(mode: WorkspaceSortMode, { sortMode, sortDirection }: SortState) {
  if (mode !== sortMode) return undefined;
  return sortDirection === "asc" ? "ascending" : "descending";
}

function SortHeaderButton({ mode, label, alignEnd, sortMode, sortDirection, onPress }: SortHeaderProps) {
  const sorted = sortMode === mode;
  const DirectionIcon = sortDirection === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => onPress(mode)}
      className={cn(
        "inline-flex min-h-[24px] items-center gap-[4px] rounded-[var(--radius-cap)] text-fine transition-colors duration-150 ease-out",
        "hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        sorted ? "font-bold text-foreground" : "font-semibold",
        alignEnd && "flex-row-reverse",
      )}
    >
      {label}
      {sorted ? <DirectionIcon aria-hidden className="size-[14px]" /> : null}
    </button>
  );
}

const headerCellClass = "py-[6px] align-bottom font-normal text-ink-2";

function SortHeader(props: SortHeaderProps) {
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={ariaSort(props.mode, props)}
      className={cn(headerCellClass, props.alignEnd ? "pl-[20px] text-right" : "text-left", props.className)}
    >
      <SortHeaderButton {...props} />
    </th>
  );
}

// The recency scale shares the activity column, so the track lines up under it and
// screen readers meet one Activity column instead of an extra decorative one.
function ActivityHeader(props: Omit<SortHeaderProps, "mode">) {
  return (
    <th
      role="columnheader"
      scope="col"
      aria-sort={ariaSort("activity", props)}
      // Last column while Created gives way: room for the scale's final label, which starts at its cut.
      className={cn(headerCellClass, "pl-[20px] text-left md:max-[900px]:pr-[12px]")}
    >
      <div className="grid grid-cols-[var(--directory-time-width)_minmax(0,1fr)] items-end gap-x-[16px]">
        <SortHeaderButton mode="activity" {...props} />
        <RecencyTrackScale className="mb-[4px]" />
      </div>
    </th>
  );
}

function SkeletonRows() {
  return (
    <tbody aria-hidden className="max-md:block">
      {Array.from({ length: SKELETON_ROW_COUNT }, (_, index) => (
        <tr key={index} data-skeleton-row className="border-b border-border max-md:flex max-md:flex-col max-md:gap-[8px] max-md:py-[12px]">
          <td className="md:h-[40px] max-md:block"><Skeleton className="h-[14px] w-2/5 md:w-3/5" /></td>
          <td className="pl-[20px] max-md:hidden"><Skeleton className="ml-auto h-[12px] w-[20px]" /></td>
          <td className="pl-[20px] max-md:hidden"><Skeleton className="ml-auto h-[12px] w-[36px]" /></td>
          <td className="max-md:block md:pl-[20px]"><Skeleton className="h-[12px] w-full" /></td>
          <td className="pl-[20px] max-md:hidden md:max-[900px]:hidden"><Skeleton className="ml-auto h-[12px] w-[44px]" /></td>
        </tr>
      ))}
    </tbody>
  );
}

interface WorkspaceDirectoryTableProps {
  preview?: DirectoryPreview;
  workspaces: Workspace[];
  now: Date;
  sortMode: WorkspaceSortMode;
  sortDirection: SortDirection;
  onSortModeChange: (mode: WorkspaceSortMode) => void;
  onToggleSortDirection: () => void;
  loading?: boolean;
  /** Shown in one row spanning the table when `workspaces` is empty. */
  emptyResult?: ReactNode;
}

export function WorkspaceDirectoryTable({
  workspaces,
  preview,
  now,
  sortMode,
  sortDirection,
  onSortModeChange,
  onToggleSortDirection,
  loading = false,
  emptyResult,
}: WorkspaceDirectoryTableProps) {
  const { t } = useTranslation();
  const [scrollerRef, overflowing] = useTableOverflow();
  const caption = t("workspaces.title");
  const firstClear = preview?.counts && sortMode === "pending" && sortDirection === "desc"
    ? workspaces.findIndex(w => preview.counts?.[w.slug] === 0)
    : -1;
  const sortState: SortState = {
    sortMode,
    sortDirection,
    onPress: (mode) => (mode === sortMode ? onToggleSortDirection() : onSortModeChange(mode)),
  };

  return (
    <>
      {loading ? <p role="status" className="sr-only">{t("workspaces.directory.loading")}</p> : null}
      <div
        ref={scrollerRef}
        data-directory-preview={preview ? "" : undefined}
        role={overflowing ? "region" : undefined}
        aria-label={overflowing ? caption : undefined}
        tabIndex={overflowing ? 0 : undefined}
        className="rounded-[var(--radius-cap)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:overflow-x-auto"
      >
        <table
          role="table"
          aria-busy={loading || undefined}
          // The activity column always draws the track at 240px or more, so the scale labels
          // never collide; below 900px the Created column gives way to keep the name readable.
          // Narrower than these minimums, the scroller takes over.
          className="w-full table-fixed border-collapse text-small [--directory-time-width:108px] max-md:block md:min-w-[704px] min-[900px]:min-w-[792px]"
        >
          <caption className="sr-only">{caption}</caption>
          <colgroup className="max-md:hidden">
            <col />
            <col className="w-[76px]" />
            <col className="w-[92px]" />
            <col className="w-[384px] md:max-[900px]:w-[396px]" />
            <col className="w-[100px] md:max-[900px]:w-0" />
            {preview && <><col className="w-[44px]" /><col className="w-[98px]" /></>}
          </colgroup>
          <thead role="rowgroup" className="max-md:hidden">
            <tr role="row" className="border-b border-rule-strong">
              <SortHeader mode="name" label={t("workspaces.directory.columns.name")} {...sortState} />
              <SortHeader mode="boards" label={t("workspaces.directory.columns.boards")} alignEnd {...sortState} />
              <SortHeader mode="cards" label={t("workspaces.directory.columns.cards")} alignEnd {...sortState} />
              <ActivityHeader label={t("workspaces.directory.columns.activity")} {...sortState} />
              <SortHeader mode="created" label={t("workspaces.directory.columns.created")} alignEnd className="md:max-[900px]:hidden" {...sortState} />
              {preview && (
                <>
                  <th scope="col"><span className="sr-only">{t("resolutionPanels.summary")}</span></th>
                  {preview.counts
                    ? <SortHeader mode="pending" label={t("homePanels.pending")} alignEnd {...sortState} />
                    : <th scope="col" className="text-right text-fine font-semibold text-ink-2">{t("homePanels.pending")}</th>}
                </>
              )}
            </tr>
          </thead>
          {loading ? (
            <SkeletonRows />
          ) : (
            <tbody role="rowgroup" className="max-md:block">
              {workspaces.length === 0 && emptyResult ? (
                <tr role="row" className="border-b border-border max-md:block">
                  <td role="cell" colSpan={preview ? COMPACT_COLUMN_COUNT : COLUMN_COUNT} className="py-[28px] max-md:block">
                    {emptyResult}
                  </td>
                </tr>
              ) : (
                workspaces.map((workspace, index) => (
                  <Fragment key={workspace.id}>
                    {index > 0 && index === firstClear && (
                      <tr className="border-b border-rule-strong">
                        <td colSpan={COMPACT_COLUMN_COUNT} className="px-[6px] pt-[20px] pb-[8px] text-fine font-semibold text-ink-2">
                          {t("homePanels.noPending")}
                        </td>
                      </tr>
                    )}
                    <WorkspaceDirectoryRow preview={preview} workspace={workspace} now={now} sortMode={sortMode} />
                  </Fragment>
                ))
              )}
            </tbody>
          )}
        </table>
      </div>
    </>
  );
}
