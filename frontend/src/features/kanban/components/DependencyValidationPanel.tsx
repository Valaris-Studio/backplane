// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Row, RowList, StatusLabel } from "@/components/signal";
import type { BoardDependencyValidation } from "@/types/kanban";

interface DependencyValidationPanelProps {
  validation: BoardDependencyValidation | undefined;
  /** Focus/open a card by id when an issue referencing it is clicked. */
  onFocusCard?: (cardId: string) => void;
  className?: string;
}

interface IssueRowProps {
  summary: string;
  cardId: string | null;
  onFocusCard?: (cardId: string) => void;
}

function IssueRow({ summary, cardId, onFocusCard }: IssueRowProps) {
  // Only an issue that names a card on this board can open it; any other is plain text.
  if (cardId == null || onFocusCard == null) {
    return (
      <Row className="items-center text-body text-foreground">
        <span className="py-[8px]">{summary}</span>
      </Row>
    );
  }
  return (
    <Row>
      <button
        type="button"
        onClick={() => onFocusCard(cardId)}
        className="w-full py-[8px] text-left text-body text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {summary}
      </button>
    </Row>
  );
}

export function DependencyValidationPanel({
  validation,
  onFocusCard,
  className,
}: DependencyValidationPanelProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);

  if (!validation) return null;

  const cycleCount = validation.cycles.length;
  const conflictCount = validation.conflicts.length;
  const orphanCount = validation.orphans.length;
  const issueCount = cycleCount + conflictCount + orphanCount;

  if (validation.ok || issueCount === 0) {
    return (
      <p role="status" className={cn("text-small", className)}>
        <StatusLabel kind="done">{t("kanban.dependencyValidation.healthy")}</StatusLabel>
      </p>
    );
  }

  // A rule above and below, no tinted box: the failure lamp and its word carry the state.
  return (
    <div role="alert" className={cn("border-y border-border", className)}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex min-h-[44px] w-full flex-wrap items-center gap-x-[12px] gap-y-[2px] text-left text-body focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <StatusLabel kind="failure">
          {t("kanban.dependencyValidation.issues", { count: issueCount })}
        </StatusLabel>
        <span className="text-small text-ink-2">
          {[
            cycleCount > 0 && t("kanban.dependencyValidation.cycleCount", { count: cycleCount }),
            conflictCount > 0 && t("kanban.dependencyValidation.conflictCount", { count: conflictCount }),
            orphanCount > 0 && t("kanban.dependencyValidation.orphanCount", { count: orphanCount }),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <ChevronDown
          aria-hidden
          className={cn(
            "ml-auto size-[16px] shrink-0 text-muted-foreground transition-transform duration-150 ease-out",
            !expanded && "-rotate-90",
          )}
        />
      </button>

      {expanded ? (
        <div className="grid gap-[12px] pb-[12px]">
          {cycleCount > 0 ? (
            <section>
              <h4 className="text-fine font-bold text-ink-2">
                {t("kanban.dependencyValidation.cyclesHeading")}
              </h4>
              <RowList className="mt-[4px] border-t border-border">
                {validation.cycles.map((cycle, i) => (
                  <IssueRow
                    key={`cycle-${i}`}
                    summary={cycle.summary}
                    cardId={cycle.card_ids[0] ?? null}
                    onFocusCard={onFocusCard}
                  />
                ))}
              </RowList>
            </section>
          ) : null}

          {conflictCount > 0 ? (
            <section>
              <h4 className="text-fine font-bold text-ink-2">
                {t("kanban.dependencyValidation.conflictsHeading")}
              </h4>
              <RowList className="mt-[4px] border-t border-border">
                {validation.conflicts.map((conflict) => (
                  <IssueRow
                    key={`conflict-${conflict.card_id}`}
                    summary={conflict.summary}
                    cardId={conflict.card_id}
                    onFocusCard={onFocusCard}
                  />
                ))}
              </RowList>
            </section>
          ) : null}

          {orphanCount > 0 ? (
            <section>
              <h4 className="text-fine font-bold text-ink-2">
                {t("kanban.dependencyValidation.orphansHeading")}
              </h4>
              <RowList className="mt-[4px] border-t border-border">
                {validation.orphans.map((orphan, i) => (
                  <IssueRow
                    key={`orphan-${i}`}
                    summary={orphan.summary}
                    cardId={orphan.card_on_board ? orphan.card_id : null}
                    onFocusCard={onFocusCard}
                  />
                ))}
              </RowList>
            </section>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
