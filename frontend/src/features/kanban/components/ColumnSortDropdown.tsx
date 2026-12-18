// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { ArrowUpDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  COLUMN_SORT_MODES,
  type ColumnSortMode,
} from "../hooks/use-column-sort";

interface Props {
  value: ColumnSortMode;
  onChange: (next: ColumnSortMode) => void;
  /**
   * When true, the dropdown is rendered as a non-interactive icon with a
   * tooltip explaining that the board-level sort is overriding it. We still
   * render the icon (don't hide it) so the column header keeps its layout.
   */
  disabled?: boolean;
  /** Size override, e.g. the 44px row a phone folds the column head into. */
  className?: string;
}

const MODE_KEYS: Record<ColumnSortMode, string> = {
  position: "columns.sortBy.position",
  updated: "columns.sortBy.updated",
  agent_activity: "columns.sortBy.agentActivity",
};

export function ColumnSortDropdown({ value, onChange, disabled = false, className }: Props) {
  const { t } = useTranslation();

  if (disabled) {
    return (
      <span
        aria-disabled="true"
        title={t("columns.sortBy.disabledByBoardSort")}
        className={cn(
          "inline-grid size-[24px] cursor-not-allowed place-items-center text-muted-foreground opacity-60 pointer-coarse:size-[44px]",
          className,
        )}
      >
        <ArrowUpDown aria-hidden className="size-[14px]" />
      </span>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("columns.sortBy.label")}
        className={cn(
          "inline-grid size-[24px] place-items-center rounded-[2px] text-ink-2 hover:bg-accent hover:text-foreground pointer-coarse:size-[44px]",
          className,
        )}
      >
        <ArrowUpDown aria-hidden className="size-[14px]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {COLUMN_SORT_MODES.map((mode) => (
          <DropdownMenuItem
            key={mode}
            onClick={() => onChange(mode)}
            aria-checked={value === mode}
            role="menuitemradio"
            className={cn(value === mode && "font-semibold text-foreground")}
          >
            {t(MODE_KEYS[mode])}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
