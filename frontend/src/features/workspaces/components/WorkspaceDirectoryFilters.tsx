// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ListFilter, Search, X } from "lucide-react";
import { Figure } from "@/components/signal";
import { Input } from "@/components/ui/input";
import { FOCUS_SEARCH_HOTKEY, useFocusSearchHotkey } from "@/features/skills/hooks/use-focus-search-hotkey";
import { cn } from "@/lib/utils";
import { WORKSPACE_DIRECTORY_FILTERS, type WorkspaceDirectoryFilter } from "../lib/workspace-directory";

interface WorkspaceDirectoryFiltersProps {
  controls?: ReactNode;
  query: string;
  onQueryChange: (query: string) => void;
  filter: WorkspaceDirectoryFilter;
  onFilterChange: (filter: WorkspaceDirectoryFilter) => void;
  filterCounts: Record<WorkspaceDirectoryFilter, number>;
}

export function WorkspaceDirectoryFilters({
  controls,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  filterCounts,
}: WorkspaceDirectoryFiltersProps) {
  const [open, setOpen] = useState(filter !== "all");
  const { t } = useTranslation();
  const searchRef = useRef<HTMLInputElement>(null);
  useFocusSearchHotkey(searchRef);
  const searchLabel = t("workspaces.searchPlaceholder");

  return (
    <div className="flex flex-wrap items-center gap-[4px] @[440px]:gap-[8px]">
      <div className="relative min-w-[104px] flex-1">
        <Search aria-hidden className="pointer-events-none absolute left-[12px] top-1/2 size-[16px] -translate-y-1/2 text-ink-2" />
        <Input
          ref={searchRef}
          type="text"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") onQueryChange("");
          }}
          placeholder={controls ? t("homePanels.search") : searchLabel}
          aria-label={searchLabel}
          aria-keyshortcuts={FOCUS_SEARCH_HOTKEY}
          autoComplete="off"
          className={cn("h-[44px] w-full pl-[36px] text-body md:h-[36px]", query ? "pr-[44px]" : "pr-[8px] @[430px]:pr-[44px]")}
        />
        {query ? (
          <button
            type="button"
            aria-label={t("workspaces.clearSearch")}
            onClick={() => {
              onQueryChange("");
              searchRef.current?.focus();
            }}
            className="absolute right-0 top-1/2 inline-flex size-[44px] -translate-y-1/2 items-center justify-center rounded-[var(--radius-cap)] text-ink-2 transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:right-[4px] md:size-[28px]"
          >
            <X aria-hidden className="size-[16px]" />
          </button>
        ) : (
          <kbd
            aria-hidden
            className="pointer-events-none absolute right-[10px] top-1/2 -translate-y-1/2 rounded-[var(--radius-cap)] border border-control px-[5px] font-data text-fine leading-[18px] text-ink-2 @max-[430px]:hidden max-md:hidden"
          >
            {FOCUS_SEARCH_HOTKEY}
          </kbd>
        )}
      </div>
      {controls}
      {controls && (
        <button
          type="button"
          aria-label={t("homePanels.filter")}
          title={t("homePanels.filter")}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="grid size-[36px] place-items-center rounded-sm text-ink-2 hover:bg-surface-1 focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-surface-1 pointer-coarse:size-[44px]"
        >
          <ListFilter aria-hidden size={16} />
        </button>
      )}
      {controls && !open && filter !== "all" && (
        <div className="w-full">
          <button
            type="button"
            onClick={() => onFilterChange("all")}
            aria-label={t("homePanels.removeFilter", { name: t(`workspaces.directory.filters.${filter}`) })}
            className="inline-flex min-h-[32px] items-center gap-[6px] rounded-sm bg-surface-1 px-[8px] text-small font-semibold focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]"
          >
            {t(`workspaces.directory.filters.${filter}`)} <X aria-hidden size={14} />
          </button>
        </div>
      )}
      <div role="group" aria-label={t("workspaces.directory.filtersLabel")} className={cn(
        "flex w-full flex-wrap gap-[4px]", controls && !open && "hidden",
      )}>
        {WORKSPACE_DIRECTORY_FILTERS.map((option) => {
          const selected = option === filter;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={selected}
              onClick={() => onFilterChange(option)}
              className={cn(
                "inline-flex min-h-[44px] items-center gap-[6px] whitespace-nowrap rounded-[var(--radius-cap)] border px-[10px] text-[12.5px] transition-colors duration-150 ease-out md:h-[28px] md:min-h-0",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                // Selection is weight plus a 3:1 boundary, never hue alone.
                selected
                  ? "border-control bg-surface-1 font-bold text-foreground"
                  : "border-transparent font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground",
              )}
            >
              {t(`workspaces.directory.filters.${option}`)}
              <Figure className="text-fine text-ink-2">{filterCounts[option]}</Figure>
            </button>
          );
        })}
      </div>
    </div>
  );
}
