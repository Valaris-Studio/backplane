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
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  isOptionChosen,
  type TrendColorBy,
  type TrendFilterOption,
} from "../utils/activity-trend-model";
import type { TrendText } from "../utils/activity-trend-text";

const CONTROL =
  "h-8 rounded-[var(--radius-cap)] border border-border/80 text-xs text-foreground";
const ALL_BOARDS = "";

interface BoardOption {
  id: string;
  name: string;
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
  boards: BoardOption[];
  boardId: string | null;
  onBoardChange: (boardId: string | null) => void;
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
  boards,
  boardId,
  onBoardChange,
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
  const boardName =
    boards.find((board) => board.id === boardId)?.name ??
    t("dashboard.activityTrend.filterBoardAll");

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span id={colorByLabelId} className="text-xs text-muted-foreground">
        {t("dashboard.activityTrend.colorBy")}
      </span>
      <div
        role="group"
        aria-labelledby={colorByLabelId}
        className={cn(CONTROL, "inline-flex overflow-hidden")}
      >
        {(["type", "person"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={colorBy === option}
            onClick={() => onColorByChange(option)}
            className={cn(
              "px-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
              colorBy === option
                ? "bg-muted font-semibold text-foreground"
                : "text-muted-foreground hover:bg-muted/50",
            )}
          >
            {t(
              option === "type"
                ? "dashboard.activityTrend.colorByType"
                : "dashboard.activityTrend.colorByPerson",
            )}
          </button>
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

      <Select
        value={boardId ?? ALL_BOARDS}
        onValueChange={(value) =>
          onBoardChange(value === ALL_BOARDS ? null : value)
        }
      >
        <SelectTrigger
          aria-label={`${t("dashboard.activityTrend.filterBoard")}: ${boardName}`}
          className={cn(
            CONTROL,
            "w-auto max-w-[14rem] gap-1.5 px-2.5 py-0 shadow-none",
          )}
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

      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="h-8 rounded-[var(--radius-cap)] px-2 text-xs font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
        >
          {t("dashboard.activityTrend.reset")}
        </button>
      )}
    </div>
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
          "inline-flex max-w-[14rem] items-center gap-1.5 bg-[color:var(--color-surface-1)] px-2.5 focus-visible:ring-offset-0",
        )}
      >
        <span className="sr-only">{label} </span>
        <span className="truncate">{value}</span>
        <ChevronDown
          aria-hidden="true"
          className="size-3.5 shrink-0 text-muted-foreground"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-72 max-w-[18rem] overflow-y-auto"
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
              className="items-start py-1.5 text-xs focus-visible:bg-accent"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "mt-px grid size-3.5 shrink-0 place-items-center rounded-[3px] border",
                  checked
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border",
                )}
              >
                {checked && <Check className="size-3" />}
              </span>
              {option.kind === "agent" && (
                <>
                  <Bot
                    aria-hidden="true"
                    className="mt-px size-3.5 shrink-0 text-muted-foreground"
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
              <span className="tabular-nums text-muted-foreground">
                {formatNumber(option.total)}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
