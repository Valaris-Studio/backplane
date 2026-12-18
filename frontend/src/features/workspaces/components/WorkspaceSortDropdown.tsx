// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  CalendarPlus,
  Check,
  Clock,
  Inbox,
  LayoutGrid,
  SortAsc,
  SquareStack,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  WORKSPACE_SORT_MODES,
  type WorkspaceSortMode,
} from "../hooks/use-workspace-sort";

interface Props {
  value: WorkspaceSortMode;
  hasCounts?: boolean;
  onChange: (next: WorkspaceSortMode) => void;
}

const MODE_META: Record<WorkspaceSortMode, { key: string; icon: LucideIcon }> = {
  pending: { key: "homePanels.pending", icon: Inbox },
  activity: { key: "workspaces.sort.activity", icon: Clock },
  created: { key: "workspaces.sort.created", icon: CalendarPlus },
  cards: { key: "workspaces.sort.cards", icon: SquareStack },
  boards: { key: "workspaces.sort.boards", icon: LayoutGrid },
  name: { key: "workspaces.sort.name", icon: SortAsc },
};

export function WorkspaceSortDropdown({ value, onChange, hasCounts }: Props) {
  const { t } = useTranslation();
  const modes = hasCounts ? ["pending" as const, ...WORKSPACE_SORT_MODES] : WORKSPACE_SORT_MODES;

  return (
    <DropdownMenu>
      {/* Named by what it shows plus hidden words ("Sort by: Activity"), so saying the visible word activates it. */}
      <DropdownMenuTrigger
        className={cn(
          buttonVariants({ variant: "ghost", size: "sm" }),
          "h-[36px] shrink-0 px-[4px] text-ink-2",
        )}
      >
        <span className="sr-only">{t("workspaces.sort.byPrefix")}</span>{" "}
        <span className="text-foreground">
          {t(MODE_META[value].key)}
        </span>
        <ChevronDown aria-hidden className="@max-[410px]:hidden" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        {modes.map((mode) => {
          const { key, icon: Icon } = MODE_META[mode];
          const active = value === mode;
          return (
            <DropdownMenuItem
              key={mode}
              role="menuitemradio"
              aria-checked={active}
              onClick={() => onChange(mode)}
              className={cn(active && "font-semibold text-primary")}
            >
              <Icon className="h-4 w-4" aria-hidden />
              <span className="flex-1">{t(key)}</span>
              {active ? <Check className="h-4 w-4" aria-hidden /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
