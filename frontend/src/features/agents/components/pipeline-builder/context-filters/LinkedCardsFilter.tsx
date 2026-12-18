// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LINKED_CARDS_DIRECTIONS } from "../../../lib/contextSourceCatalog";
import { FieldLabel } from "../kinds/FieldLabel";

// Wire shape: `{ filter: { direction?: "depends_on" | "blocks" | "both", limit?: number } }`.
// Backend treats omitted fields as "no constraint on this dimension".
export interface LinkedCardsFilterValue {
  direction?: string;
  limit?: number;
}

interface Props {
  value: LinkedCardsFilterValue;
  onChange: (next: LinkedCardsFilterValue) => void;
  id?: string;
}

const ANY_SENTINEL = "__any__";

function patch(
  current: LinkedCardsFilterValue,
  field: keyof LinkedCardsFilterValue,
  value: string | number | undefined,
): LinkedCardsFilterValue {
  const next = { ...current };
  if (value === undefined || value === "") {
    delete next[field];
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (next as any)[field] = value;
  }
  return next;
}

export function LinkedCardsFilter({ value, onChange, id }: Props) {
  const { t } = useTranslation();
  const rootId = useId();
  const fieldId = (name: string) => `${rootId}-${name}`;
  const directionValue =
    value.direction === undefined || value.direction === ""
      ? ANY_SENTINEL
      : value.direction;

  return (
    <div className="grid gap-[10px] sm:grid-cols-2" data-testid={id}>
      <div>
        <FieldLabel id={fieldId("direction-label")}>
          {t("pipelineBuilder.llm.contextSources.filter.linkedCards.direction")}
        </FieldLabel>
        <Select
          value={directionValue}
          onValueChange={(v) =>
            onChange(patch(value, "direction", v === ANY_SENTINEL ? undefined : v))
          }
        >
          <SelectTrigger
            id={fieldId("direction")}
            aria-labelledby={`${fieldId("direction-label")} ${fieldId("direction")}`}
          >
            <SelectValue>
              {value.direction ||
                t(
                  "pipelineBuilder.llm.contextSources.filter.linkedCards.anyDirection",
                )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY_SENTINEL}>
              {t(
                "pipelineBuilder.llm.contextSources.filter.linkedCards.anyDirection",
              )}
            </SelectItem>
            {LINKED_CARDS_DIRECTIONS.map((d) => (
              <SelectItem key={d} value={d}>
                {d}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div>
        <FieldLabel htmlFor={fieldId("limit")}>
          {t("pipelineBuilder.llm.contextSources.filter.linkedCards.limit")}
        </FieldLabel>
        <Input
          id={fieldId("limit")}
          type="number"
          min={1}
          max={50}
          value={value.limit ?? ""}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === "") {
              onChange(patch(value, "limit", undefined));
              return;
            }
            const n = Number.parseInt(raw, 10);
            onChange(patch(value, "limit", Number.isFinite(n) ? n : undefined));
          }}
          placeholder="10"
          className="font-data"
        />
      </div>
    </div>
  );
}
