// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowRight, PanelRight } from "lucide-react";
import { resolutionCenterLink } from "@/features/resolution/decision-links";
import { Figure, Lamp, RecencyTrack } from "@/components/signal";
import { ContextLink } from "@/components/shared/ContextLink";
import { formatExactDateTime, formatShortDate, formatWhen } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Workspace } from "@/types/workspace";
import type { WorkspaceSortMode } from "../hooks/use-workspace-sort";
import { addressDiffersFromName, parseApiTimestamp, workspaceActivityAt, workspaceHref } from "../lib/workspace-directory";

// Above the row's stretched link, so hovering a time shows its exact moment.
const TIME_CLASS = "relative z-[1] tabular-nums";

export interface DirectoryPreview {
  selected?: string;
  show: (workspace: Workspace) => void;
  counts?: Record<string, number>;
}

interface WorkspaceDirectoryRowProps {
  preview?: DirectoryPreview;
  workspace: Workspace;
  now: Date;
  sortMode?: WorkspaceSortMode;
}

function SortableCell({
  field,
  sortMode,
  className,
  children,
}: {
  field: WorkspaceSortMode;
  sortMode?: WorkspaceSortMode;
  className?: string;
  children: ReactNode;
}) {
  const sorted = sortMode === field;
  return (
    <td
      // Explicit roles keep the table's semantics when the stacked layout changes display.
      role="cell"
      data-sort-field={field}
      data-sort-active={sorted}
      className={cn("whitespace-nowrap md:pl-[20px]", sorted && "text-foreground", className)}
    >
      {children}
    </td>
  );
}

export function WorkspaceDirectoryRow({ workspace, now, sortMode, preview }: WorkspaceDirectoryRowProps) {
  const { t } = useTranslation();
  const selected = preview?.selected === workspace.id;
  const pending = preview?.counts?.[workspace.slug];
  const previewLabel = t("homePanels.preview", { name: workspace.name });
  const activityAt = workspaceActivityAt(workspace);
  const createdAt = parseApiTimestamp(workspace.created_at);
  // The exact moments are spoken, not only a hover title, which touch and screen readers miss.
  const activityMoment = t("workspaces.activeAria", { date: formatExactDateTime(activityAt) });
  const createdMoment = t("workspaces.createdAria", { date: formatExactDateTime(createdAt) });
  const addressId = useId();
  const createdNoteId = useId();
  const hasBoardCount = workspace.board_count != null;
  const hasCardCount = workspace.card_count != null;

  return (
    <tr
      role="row"
      data-workspace-row
      className={cn(
        // The link's ::after overlay is the row-wide hit area, so the row must be its
        // containing block. WebKit ignores position:relative on <tr> (the overlay of the
        // last row then covers the whole page); a transform makes it one in every engine.
        "relative [transform:translate(0)] border-b border-border transition-colors duration-150 ease-out",
        selected ? "bg-sidebar-background outline-1 -outline-offset-1 outline-primary"
          : "hover:bg-surface-1 has-[:focus-visible]:bg-surface-1",
        "max-md:flex max-md:flex-wrap max-md:items-baseline max-md:gap-x-[12px] max-md:gap-y-[4px] max-md:py-[10px]",
      )}
    >
      <th
        role="rowheader"
        scope="row"
        data-sort-field="name"
        data-sort-active={sortMode === "name"}
        // One line with an ellipsis; while the row's link has keyboard focus the cell unfolds.
        className="truncate text-left font-normal md:h-[40px] has-[:focus-visible]:whitespace-normal max-md:basis-full max-md:whitespace-normal"
      >
        <ContextLink
          to={workspaceHref(workspace.slug)}
          title={[t("workspaces.directory.nameAtAddress", { name: workspace.name, address: workspace.slug }), createdMoment].join("\n")}
          aria-describedby={`${addressId} ${createdNoteId}`}
          className={cn(
            "text-row font-semibold outline-none",
            preview
              ? "relative z-[2] inline-flex min-h-[36px] max-w-full items-center gap-[6px] text-primary underline-offset-4 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:min-h-[44px]"
              : "text-foreground after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring",
          )}
        >
          {workspace.name}
          {preview && <ArrowRight aria-hidden className="size-[14px] shrink-0" />}
        </ContextLink>
        {/* Shown only when it says more than the name; always the link's description. */}
        <span
          id={addressId}
          hidden={!addressDiffersFromName(workspace)}
          className="ml-[8px] font-data text-fine text-muted-foreground [overflow-wrap:anywhere]"
        >
          /{workspace.slug}
        </span>
        {/* Where the Created column gives way (768 to 899px) the date stays in the row,
            read once: displayed only at those widths, and always in the link's description. */}
        <span id={createdNoteId} className="sr-only hidden md:max-[900px]:inline">
          {createdMoment}
        </span>
      </th>
      <SortableCell field="boards" sortMode={sortMode} className="text-small text-ink-2 md:text-right">
        {hasBoardCount ? (
          <>
            <Figure className="text-figure text-foreground">{workspace.board_count}</Figure>
            <span className="md:hidden"> {t("workspaces.directory.boardsUnit", { count: workspace.board_count ?? 0 })}</span>
          </>
        ) : null}
      </SortableCell>
      <SortableCell field="cards" sortMode={sortMode} className="text-small text-ink-2 md:text-right">
        {!hasCardCount ? null : workspace.card_count === 0 ? (
          t("workspaces.directory.noCards")
        ) : (
          <>
            <Figure className="text-figure text-foreground">{workspace.card_count}</Figure>
            <span className="md:hidden"> {t("workspaces.directory.cardsUnit", { count: workspace.card_count ?? 0 })}</span>
          </>
        )}
      </SortableCell>
      <SortableCell field="activity" sortMode={sortMode} className="text-small text-ink-2 max-md:order-last max-md:basis-full md:max-[900px]:pr-[12px]">
        <div className="flex items-center gap-[12px] md:grid md:grid-cols-[var(--directory-time-width)_minmax(0,1fr)] md:gap-x-[16px]">
          <time dateTime={activityAt.toISOString()} title={activityMoment} className={cn(!preview && TIME_CLASS, "shrink-0")}>
            <span>{formatWhen(activityAt, { now })}</span>
            <span className="sr-only">{activityMoment}</span>
          </time>
          <RecencyTrack at={activityAt} now={now} className="min-w-[64px] flex-1" />
        </div>
      </SortableCell>
      {/* The one column that yields on narrow tables; it stays in stacked rows and as a sort mode. */}
      <SortableCell field="created" sortMode={sortMode} className="text-small text-ink-2 md:overflow-hidden md:text-ellipsis md:text-right md:max-[900px]:hidden">
        <time dateTime={createdAt.toISOString()} title={createdMoment} className={preview ? undefined : TIME_CLASS}>
          <span>
            <span className="md:hidden">{t("workspaces.createdLabel")} </span>
            {formatShortDate(createdAt, { now })}
          </span>
          <span className="sr-only">{createdMoment}</span>
        </time>
      </SortableCell>
      {preview && (
        <>
          <td role="cell" className="text-center">
            {/* Only this button stretches across the row. The two independent
                links sit above its hit area and keep native browser behavior. */}
            <button
              type="button"
              title={previewLabel}
              data-preview={workspace.id}
              aria-label={previewLabel}
              aria-pressed={selected}
              onClick={() => preview.show(workspace)}
              className={cn(
                "inline-flex size-[32px] items-center justify-center rounded-[var(--radius-cap)] outline-none after:absolute after:inset-0 after:z-[1] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring",
                selected ? "bg-primary text-primary-foreground" : "text-ink-2 hover:bg-sidebar-background hover:text-primary",
              )}
            >
              <PanelRight aria-hidden className="size-[16px]" />
            </button>
          </td>
          <td role="cell" className="pr-[5px] text-right">
            {pending != null && pending > 0 && (
              <ContextLink
                to={resolutionCenterLink(workspace.slug)}
                aria-label={t("homePanels.questionCount", { count: pending, name: workspace.name })}
                className="relative z-[2] inline-flex min-h-[44px] min-w-[44px] items-center justify-end rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="inline-flex min-w-[44px] items-center justify-between gap-[6px] rounded-[var(--radius-cap)] bg-waiting-fill px-[7px] py-[3px] text-waiting-fill-foreground">
                  <Lamp kind="waiting" className="text-current" />
                  <Figure className="font-bold">{pending}</Figure>
                </span>
              </ContextLink>
            )}
          </td>
        </>
      )}
    </tr>
  );
}
