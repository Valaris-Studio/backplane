// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Bot, Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Figure } from "@/components/signal";
import { cn } from "@/lib/utils";
import {
  isOptionChosen,
  type TrendColorBy,
  type TrendFilterOption,
} from "../utils/activity-trend-model";
import type { TrendText } from "../utils/activity-trend-text";
import { TrendSegmentButton } from "./ActivityTrendSection";

// A quiet button: the control boundary at 3:1, no fill.
const CONTROL =
  "h-[30px] rounded-[var(--radius-cap)] border border-control bg-transparent text-small font-semibold text-foreground max-md:h-[44px] pointer-coarse:min-h-[44px]";
const ALL_BOARDS = "";

export interface TrendBoardOption {
  id: string;
  name: string;
}

interface TrendBoardFilter {
  boards: TrendBoardOption[];
  boardId: string | null;
  onBoardChange: (boardId: string | null) => void;
}

interface ActivityTrendFiltersProps {
  colorBy: TrendColorBy;
  onColorByChange: (colorBy: TrendColorBy) => void;
  actorOptions: TrendFilterOption[];
  selectedActors: string[];
  onActorChoice: (option: TrendFilterOption) => void;
  familyOptions: TrendFilterOption[];
  selectedFamilies: string[];
  onFamilyChoice: (option: TrendFilterOption) => void;
  /** Left out where activity spans workspaces: boards belong to one. */
  boardFilter?: TrendBoardFilter;
  /** Present only while something is filtered. */
  onReset?: () => void;
  text: TrendText;
}

export function ActivityTrendFilters({
  colorBy,
  onColorByChange,
  actorOptions,
  selectedActors,
  onActorChoice,
  familyOptions,
  selectedFamilies,
  onFamilyChoice,
  boardFilter,
  onReset,
  text,
}: ActivityTrendFiltersProps) {
  const { t } = useTranslation();
  const colorByLabelId = useId();
  const someSelected = (count: number) =>
    t("dashboard.activityTrend.filterPeopleSome", { count });
  // Counted by option, not by key: "N others" is one choice however many
  // server folds it stands for.
  const chosenActors = actorOptions.filter((option) =>
    isOptionChosen(option, selectedActors),
  );
  const chosenFamilies = familyOptions.filter((option) =>
    isOptionChosen(option, selectedFamilies),
  );
  const onlyFamily = chosenFamilies.length === 1 ? chosenFamilies[0] : undefined;

  return (
    <div className="mt-[14px] flex flex-wrap items-center gap-[8px]">
      <span id={colorByLabelId} className="text-small text-ink-2">
        {t("dashboard.activityTrend.colorBy")}
      </span>
      <div
        role="group"
        aria-labelledby={colorByLabelId}
        className="inline-flex gap-[2px]"
      >
        {(["type", "person"] as const).map((option) => (
          <TrendSegmentButton
            key={option}
            pressed={colorBy === option}
            onClick={() => onColorByChange(option)}
          >
            {t(
              option === "type"
                ? "dashboard.activityTrend.colorByType"
                : "dashboard.activityTrend.colorByPerson",
            )}
          </TrendSegmentButton>
        ))}
      </div>

      <MultiSelectMenu
        label={t("dashboard.activityTrend.filterPeople")}
        value={
          selectedActors.length === 0
            ? t("dashboard.activityTrend.filterPeopleAll")
            : someSelected(chosenActors.length)
        }
        options={actorOptions}
        selected={selectedActors}
        onChoice={onActorChoice}
        text={text}
      />
      <MultiSelectMenu
        label={t("dashboard.activityTrend.filterTypes")}
        value={
          selectedFamilies.length === 0
            ? t("dashboard.activityTrend.filterTypesAll")
            : onlyFamily
              ? text.entryName(onlyFamily)
              : someSelected(chosenFamilies.length)
        }
        options={familyOptions}
        selected={selectedFamilies}
        onChoice={onFamilyChoice}
        text={text}
      />

      {boardFilter && <BoardSelect {...boardFilter} />}

      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="h-[30px] rounded-[var(--radius-cap)] px-[8px] text-small font-semibold text-foreground underline max-md:h-[44px] pointer-coarse:min-h-[44px] decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("dashboard.activityTrend.reset")}
        </button>
      )}
    </div>
  );
}

function BoardSelect({ boards, boardId, onBoardChange }: TrendBoardFilter) {
  const { t } = useTranslation();
  const boardName =
    boards.find((board) => board.id === boardId)?.name ??
    t("dashboard.activityTrend.filterBoardAll");

  return (
    <Select
      value={boardId ?? ALL_BOARDS}
      onValueChange={(value) => onBoardChange(value === ALL_BOARDS ? null : value)}
    >
      <SelectTrigger
        aria-label={`${t("dashboard.activityTrend.filterBoard")}: ${boardName}`}
        className={cn(CONTROL, "w-auto max-w-[196px] gap-[6px] px-[10px] py-0 shadow-none")}
      >
        <SelectValue placeholder={t("dashboard.activityTrend.filterBoardAll")}>
          {boardName}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_BOARDS}>
          {t("dashboard.activityTrend.filterBoardAll")}
        </SelectItem>
        {boards.map((board) => (
          <SelectItem key={board.id} value={board.id}>
            {board.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface MultiSelectMenuProps {
  label: string;
  value: string;
  options: TrendFilterOption[];
  /** Empty means no restriction: every option counts. */
  selected: string[];
  onChoice: (option: TrendFilterOption) => void;
  text: TrendText;
}

function MultiSelectMenu({
  label,
  value,
  options,
  selected,
  onChoice,
  text,
}: MultiSelectMenuProps) {
  const { t } = useTranslation();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          CONTROL,
          "inline-flex max-w-[196px] items-center gap-[6px] px-[10px] transition-colors duration-150 hover:bg-surface-1 focus-visible:ring-offset-0",
        )}
      >
        <span className="sr-only">{label} </span>
        <span className="truncate">{value}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-[14px] shrink-0 text-muted-foreground"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[288px] max-w-[252px] overflow-y-auto"
      >
        {options.map((option) => {
          const checked = isOptionChosen(option, selected);
          return (
            <DropdownMenuItem
              key={option.key}
              role="menuitemcheckbox"
              aria-checked={checked}
              // The hidden agent badge must not decide what a typed letter reaches.
              textValue={text.entryName(option)}
              // A multi-select stays open, so several choices take one visit.
              closeOnClick={false}
              onClick={() => onChoice(option)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                onChoice(option);
              }}
              className="min-h-[36px] items-start py-[8px] text-small focus-visible:bg-accent"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-[2px] grid size-[14px] shrink-0 place-items-center rounded-[3px] border",
                  checked
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-control",
                )}
              >
                {checked && <Check className="size-[12px]" />}
              </span>
              {option.kind === "agent" && (
                <>
                  <Bot
                    aria-hidden="true"
                    className="mt-[2px] size-[14px] shrink-0 text-muted-foreground"
                  />
                  <span className="sr-only">
                    {t("dashboard.activityTrend.agentBadge")}
                  </span>{" "}
                </>
              )}
              {/* Long names wrap to a second line instead of being cut. */}
              <span className="line-clamp-2 min-w-0 flex-1 break-words">
                {text.entryName(option)}
              </span>{" "}
              <Figure className="text-figure text-muted-foreground">{option.total}</Figure>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
