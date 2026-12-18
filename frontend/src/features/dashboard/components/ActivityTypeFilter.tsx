// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import type { ActivityEntityType } from "@/types/activity";

interface ActivityTypeFilterProps {
  /** Entity types actually present in the feed, in display order. */
  entityTypes: ActivityEntityType[];
  selected: ActivityEntityType | null;
  onSelect: (entityType: ActivityEntityType | null) => void;
}

/**
 * Client-side entity-type chips over the dashboard's recent-activity feed.
 *
 * Chips are derived from the feed rather than from the ActivityEntityType enum:
 * the feed is short, so an enum-driven chip row would offer a dozen options that
 * each filter it down to nothing. One option is likewise no choice at all — the
 * row hides itself rather than render a chip that cannot change the result.
 */
export function ActivityTypeFilter({
  entityTypes,
  selected,
  onSelect,
}: ActivityTypeFilterProps) {
  const { t } = useTranslation();

  if (entityTypes.length < 2) return null;

  return (
    // One line that scrolls sideways when the column is narrow: wrapped chips read as a
    // stray second heading.
    <div
      role="group"
      aria-label={t("dashboard.activityFilter.label")}
      className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <Chip
        testId="activity-type-chip-all"
        active={selected === null}
        onClick={() => onSelect(null)}
        label={t("dashboard.activityFilter.all")}
      />
      {entityTypes.map((entityType) => (
        <Chip
          key={entityType}
          testId={`activity-type-chip-${entityType}`}
          active={selected === entityType}
          // Clicking the active chip clears it — the chip is the only affordance
          // in reach once a filter is on.
          onClick={() => onSelect(selected === entityType ? null : entityType)}
          // The feed can carry a type newer than this catalog: its own name beats a raw key.
          label={t(`activity.entityTypes.${entityType}`, { defaultValue: entityType })}
        />
      ))}
    </div>
  );
}

interface ChipProps {
  testId: string;
  active: boolean;
  onClick: () => void;
  label: string;
}

function Chip({ testId, active, onClick, label }: ChipProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-activity-type-chip=""
      aria-pressed={active}
      onClick={onClick}
      // Selection reads by weight and a 3:1 boundary, never by hue alone.
      className={cn(
        "inline-flex h-[28px] pointer-coarse:h-[44px] cursor-pointer items-center rounded-sm px-[10px] text-[12.5px] whitespace-nowrap transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        active
          ? "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
          : "font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}
