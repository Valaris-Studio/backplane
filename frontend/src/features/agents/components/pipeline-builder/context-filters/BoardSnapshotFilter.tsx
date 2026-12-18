// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { FieldLabel } from "../kinds/FieldLabel";

// Wire shape: `{ filter: { include_done?: boolean, max_cards_per_column?: int } }`.
// Backend defaults: include_done=false, max_cards_per_column=20 (cap 100).
export interface BoardSnapshotFilterValue {
  include_done?: boolean;
  max_cards_per_column?: number;
}

interface Props {
  value: BoardSnapshotFilterValue;
  onChange: (next: BoardSnapshotFilterValue) => void;
  id?: string;
}

export function BoardSnapshotFilter({ value, onChange, id }: Props) {
  const { t } = useTranslation();
  const maxCardsId = useId();
  return (
    <div className="grid gap-[10px] sm:grid-cols-2" data-testid={id}>
      <label className="flex min-h-[36px] cursor-pointer items-center gap-[8px] text-body text-foreground">
        <input
          type="checkbox"
          checked={Boolean(value.include_done)}
          onChange={(e) => {
            const next = { ...value };
            if (e.target.checked) {
              next.include_done = true;
            } else {
              delete next.include_done;
            }
            onChange(next);
          }}
          className="size-[16px] shrink-0 accent-primary"
        />
        {t("pipelineBuilder.llm.contextSources.filter.boardSnapshot.includeDone")}
      </label>

      <div>
        <FieldLabel htmlFor={maxCardsId}>
          {t("pipelineBuilder.llm.contextSources.filter.boardSnapshot.maxCards")}
        </FieldLabel>
        <Input
          id={maxCardsId}
          type="number"
          min={1}
          max={100}
          value={value.max_cards_per_column ?? ""}
          onChange={(e) => {
            const raw = e.target.value;
            const next = { ...value };
            if (raw === "") {
              delete next.max_cards_per_column;
            } else {
              const n = Number.parseInt(raw, 10);
              if (Number.isFinite(n)) {
                next.max_cards_per_column = n;
              } else {
                delete next.max_cards_per_column;
              }
            }
            onChange(next);
          }}
          placeholder="20"
          className="font-data"
        />
      </div>
    </div>
  );
}
