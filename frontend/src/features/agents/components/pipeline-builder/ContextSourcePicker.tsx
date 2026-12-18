// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CONTEXT_SOURCE_CATALOG,
  lookupContextSource,
} from "../../lib/contextSourceCatalog";
import type { ContextSourceEntry } from "../../api/pipelineConfig";
import { CardNotesFilter } from "./context-filters/CardNotesFilter";
import {
  SiblingCardsFilter,
  type SiblingCardsFilterValue,
} from "./context-filters/SiblingCardsFilter";
import {
  BoardSnapshotFilter,
  type BoardSnapshotFilterValue,
} from "./context-filters/BoardSnapshotFilter";
import {
  LinkedCardsFilter,
  type LinkedCardsFilterValue,
} from "./context-filters/LinkedCardsFilter";
import {
  ExecutionHistoryFilter,
  type ExecutionHistoryFilterValue,
} from "./context-filters/ExecutionHistoryFilter";
import {
  CardActivityFilter,
  type CardActivityFilterValue,
} from "./context-filters/CardActivityFilter";
import {
  PipelineExpectationsFilter,
  type PipelineExpectationsFilterValue,
} from "./context-filters/PipelineExpectationsFilter";
import { FieldLabel } from "./kinds/FieldLabel";

interface Props {
  value: ContextSourceEntry[];
  onChange: (next: ContextSourceEntry[]) => void;
  id?: string;
}

const DEFAULT_KIND = CONTEXT_SOURCE_CATALOG[0]?.kind ?? "card_notes";

export function ContextSourcePicker({ value, onChange, id }: Props) {
  const { t } = useTranslation();
  const rootId = useId();

  function addRow() {
    onChange([...value, { kind: DEFAULT_KIND }]);
  }

  function updateRow(index: number, patch: Partial<ContextSourceEntry>) {
    const next = value.map((entry, i) =>
      i === index ? { ...entry, ...patch } : entry,
    );
    onChange(next);
  }

  function removeRow(index: number) {
    onChange(value.filter((_, i) => i !== index));
  }

  return (
    <div id={id} className="space-y-[10px]">
      {value.length === 0 ? (
        <p className="text-small text-muted-foreground">
          {t("pipelineBuilder.llm.contextSources.empty")}
        </p>
      ) : (
        <ul role="list">
          {value.map((entry, index) => {
            const catalog = lookupContextSource(entry.kind);
            const rowId = `${rootId}-row-${index}`;
            return (
              <li
                key={index}
                className="border-b border-border py-[10px] first:pt-0"
                data-testid={`context-source-row-${index}`}
              >
                <div className="grid gap-[10px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
                  <div>
                    <FieldLabel htmlFor={`${rowId}-kind`} tooltipKey="pipelineContextSourceKind">
                      {t("pipelineBuilder.llm.contextSources.kindLabel")}
                    </FieldLabel>
                    <Select
                      value={entry.kind}
                      onValueChange={(kind) =>
                        // Reset filter when switching kinds — schemas don't
                        // overlap and stale keys would silently fail validation.
                        updateRow(index, { kind, filter: undefined })
                      }
                    >
                      <SelectTrigger id={`${rowId}-kind`}>
                        <SelectValue>
                          {catalog ? t(catalog.displayNameKey) : entry.kind}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {CONTEXT_SOURCE_CATALOG.map((opt) => (
                          <SelectItem key={opt.kind} value={opt.kind}>
                            {t(opt.displayNameKey)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <FieldLabel htmlFor={`${rowId}-filter`} tooltipKey="pipelineContextSourceFilter">
                      {t("pipelineBuilder.llm.contextSources.filterLabel")}
                    </FieldLabel>
                    {entry.kind === "card_notes" ? (
                      <CardNotesFilter
                        id={`${rowId}-filter`}
                        value={(entry.filter?.kind as string | undefined) ?? ""}
                        onChange={(noteKind) =>
                          updateRow(index, {
                            filter: noteKind ? { kind: noteKind } : undefined,
                          })
                        }
                      />
                    ) : entry.kind === "sibling_cards" ? (
                      <SiblingCardsFilter
                        id={`${rowId}-filter`}
                        value={(entry.filter as SiblingCardsFilterValue) ?? {}}
                        onChange={(next) =>
                          updateRow(index, {
                            filter:
                              Object.keys(next).length === 0
                                ? undefined
                                : (next as Record<string, unknown>),
                          })
                        }
                      />
                    ) : entry.kind === "board_snapshot" ? (
                      <BoardSnapshotFilter
                        id={`${rowId}-filter`}
                        value={(entry.filter as BoardSnapshotFilterValue) ?? {}}
                        onChange={(next) =>
                          updateRow(index, {
                            filter:
                              Object.keys(next).length === 0
                                ? undefined
                                : (next as Record<string, unknown>),
                          })
                        }
                      />
                    ) : entry.kind === "linked_cards" ? (
                      <LinkedCardsFilter
                        id={`${rowId}-filter`}
                        value={(entry.filter as LinkedCardsFilterValue) ?? {}}
                        onChange={(next) =>
                          updateRow(index, {
                            filter:
                              Object.keys(next).length === 0
                                ? undefined
                                : (next as Record<string, unknown>),
                          })
                        }
                      />
                    ) : entry.kind === "execution_history" ? (
                      <ExecutionHistoryFilter
                        id={`${rowId}-filter`}
                        value={
                          (entry.filter as ExecutionHistoryFilterValue) ?? {}
                        }
                        onChange={(next) =>
                          updateRow(index, {
                            filter:
                              Object.keys(next).length === 0
                                ? undefined
                                : (next as Record<string, unknown>),
                          })
                        }
                      />
                    ) : entry.kind === "card_activity" ? (
                      <CardActivityFilter
                        id={`${rowId}-filter`}
                        value={(entry.filter as CardActivityFilterValue) ?? {}}
                        onChange={(next) =>
                          updateRow(index, {
                            filter:
                              Object.keys(next).length === 0
                                ? undefined
                                : (next as Record<string, unknown>),
                          })
                        }
                      />
                    ) : entry.kind === "pipeline_expectations" ? (
                      <PipelineExpectationsFilter
                        id={`${rowId}-filter`}
                        value={
                          (entry.filter as PipelineExpectationsFilterValue) ?? {}
                        }
                        onChange={(next) =>
                          updateRow(index, {
                            filter:
                              Object.keys(next).length === 0
                                ? undefined
                                : (next as Record<string, unknown>),
                          })
                        }
                      />
                    ) : (
                      <p className="flex min-h-[36px] items-center text-small text-muted-foreground">
                        {t("pipelineBuilder.llm.contextSources.filter.none")}
                      </p>
                    )}
                  </div>

                  <div>
                    <FieldLabel htmlFor={`${rowId}-as`} tooltipKey="pipelineContextSourceAs">
                      {t("pipelineBuilder.llm.contextSources.asLabel")}
                    </FieldLabel>
                    <Input
                      id={`${rowId}-as`}
                      value={entry.as ?? ""}
                      onChange={(e) => {
                        const trimmed = e.target.value;
                        updateRow(index, {
                          as: trimmed === "" ? undefined : trimmed,
                        });
                      }}
                      placeholder={t(
                        "pipelineBuilder.llm.contextSources.asPlaceholder",
                      )}
                      className="font-mono"
                    />
                  </div>

                  <div className="flex items-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeRow(index)}
                      className="text-muted-foreground hover:text-failure"
                      aria-label={t(
                        "pipelineBuilder.llm.contextSources.removeSource",
                      )}
                    >
                      <X />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Button type="button" size="sm" variant="outline" onClick={addRow}>
        <Plus />
        {t("pipelineBuilder.llm.contextSources.addSource")}
      </Button>
    </div>
  );
}
