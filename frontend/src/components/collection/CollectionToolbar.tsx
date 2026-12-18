// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, LayoutGrid, List, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import type { CollectionViewControls, ViewMode } from "./use-collection-view";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface CollectionToolbarProps<T> {
  controls: CollectionViewControls<T>;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  searchPlaceholder?: string;
  /**
   * Optional feature-owned filter widgets. The toolbar renders the slot in a
   * row beneath the primary controls. Pass `null` if no filters are needed.
   */
  filterSlot?: ReactNode;
  resultLabel?: string;
}

export function CollectionToolbar<T>({
  controls,
  viewMode,
  onViewModeChange,
  searchPlaceholder,
  filterSlot,
  resultLabel,
}: CollectionToolbarProps<T>) {
  const { t } = useTranslation();
  const {
    search,
    setSearch,
    sortId,
    setSortId,
    sortDirection,
    toggleSortDirection,
    sorters,
    activeFilterCount,
    resetFilters,
  } = controls;

  const activeSorter = sorters.find((s) => s.id === sortId) ?? sorters[0];
  const hasActiveControls = activeFilterCount > 0 || search.length > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 basis-full sm:max-w-md sm:flex-1 sm:basis-auto">
          <Search className="pointer-events-none absolute left-[12px] top-1/2 size-[16px] -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder ?? t("collection.searchPlaceholder")}
            className="pl-[38px]"
            aria-label={searchPlaceholder ?? t("collection.searchPlaceholder")}
          />
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              "inline-flex h-[var(--control-height-md)] items-center gap-2 rounded-[var(--radius-cap)] border border-control px-3 text-small font-medium text-foreground hover:bg-accent pointer-coarse:min-h-[44px]",
            )}
          >
            <span className="text-muted-foreground">{t("collection.sortBy")}:</span>
            <span>{activeSorter?.label}</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>{t("collection.sortBy")}</DropdownMenuLabel>
            {sorters.map((s) => (
              <DropdownMenuItem
                key={s.id}
                onClick={() => setSortId(s.id)}
                className={cn(s.id === sortId && "font-semibold ring-1 ring-inset ring-control")}
              >
                {s.label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={toggleSortDirection}>
              {sortDirection === "asc" ? (
                <ArrowUp className="size-[16px]" />
              ) : (
                <ArrowDown className="size-[16px]" />
              )}
              {sortDirection === "asc"
                ? t("collection.ascending")
                : t("collection.descending")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={toggleSortDirection}
          aria-label={
            sortDirection === "asc"
              ? t("collection.ascending")
              : t("collection.descending")
          }
        >
          {sortDirection === "asc" ? (
            <ArrowUp className="size-[16px]" />
          ) : (
            <ArrowDown className="size-[16px]" />
          )}
        </Button>

        <div className="ml-auto flex items-center gap-2">
          {resultLabel ? (
            <span className="text-small text-muted-foreground">{resultLabel}</span>
          ) : null}
          <div
            className="inline-flex h-[var(--control-height-md)] items-center gap-0.5"
            role="group"
            aria-label={t("collection.viewMode")}
          >
            <button
              type="button"
              onClick={() => onViewModeChange("grid")}
              aria-pressed={viewMode === "grid"}
              aria-label={t("collection.grid")}
              className={cn(
                "inline-flex size-[36px] items-center justify-center rounded-[var(--radius-cap)] text-ink-2 pointer-coarse:size-[44px] transition-colors duration-150 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "grid" && "bg-surface-1 text-foreground ring-1 ring-inset ring-control",
              )}
            >
              <LayoutGrid className="size-[16px]" />
            </button>
            <button
              type="button"
              onClick={() => onViewModeChange("list")}
              aria-pressed={viewMode === "list"}
              aria-label={t("collection.list")}
              className={cn(
                "inline-flex size-[36px] items-center justify-center rounded-[var(--radius-cap)] text-ink-2 pointer-coarse:size-[44px] transition-colors duration-150 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                viewMode === "list" && "bg-surface-1 text-foreground ring-1 ring-inset ring-control",
              )}
            >
              <List className="size-[16px]" />
            </button>
          </div>
        </div>
      </div>

      {filterSlot || hasActiveControls ? (
        <div className="flex flex-wrap items-center gap-2">
          {filterSlot}
          {hasActiveControls ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="text-muted-foreground"
            >
              <X className="size-[14px]" />
              {t("collection.clear")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
