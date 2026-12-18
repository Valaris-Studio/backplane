// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import {
  Bug,
  ChevronsUp,
  Link2,
  Lock,
  Minus,
  SignalHigh,
  SignalLow,
  SignalMedium,
  Sparkles,
  SquareCheckBig,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { StatusLabel } from "@/components/signal";
import { cn } from "@/lib/utils";
import type { Card, CardType, Priority } from "@/types/kanban";
import { priorityLabel } from "../utils/priority-label";

// Type and priority are told by a drawn shape plus a word, never by a hue.
const CARD_TYPE_ICON: Record<CardType, LucideIcon> = {
  task: SquareCheckBig,
  bug: Bug,
  feature: Sparkles,
  issue: TriangleAlert,
};

const PRIORITY_ICON: Record<Priority, LucideIcon> = {
  urgent: ChevronsUp,
  high: SignalHigh,
  medium: SignalMedium,
  low: SignalLow,
  none: Minus,
};

const FACET = "inline-flex min-w-0 items-center gap-[5px] whitespace-nowrap";

export function CardTypeLabel({ type, className }: { type: CardType; className?: string }) {
  const { t } = useTranslation();
  const Icon = CARD_TYPE_ICON[type] ?? SquareCheckBig;
  return (
    <span data-card-type={type} className={cn(FACET, className)}>
      <Icon aria-hidden className="size-[14px] shrink-0" />
      <span className="truncate">{t(`cards.types.${type}`, { defaultValue: type })}</span>
    </span>
  );
}

export function CardPriorityLabel({
  priority,
  className,
  emphasizeUrgent = true,
}: {
  priority: Priority;
  className?: string;
  // Off in lists of choices, where weight would read as "selected".
  emphasizeUrgent?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = PRIORITY_ICON[priority] ?? Minus;
  return (
    <span
      data-card-priority={priority}
      className={cn(
        FACET,
        // Urgent is told by weight and its own glyph; red stays reserved for failure.
        emphasizeUrgent && priority === "urgent" && "font-bold text-foreground",
        className,
      )}
    >
      <Icon aria-hidden className="size-[14px] shrink-0" />
      <span className="truncate">{priorityLabel(t, priority)}</span>
    </span>
  );
}

/**
 * Dependency state in words. A blocked card in an active column is a failure
 * (work started on something that cannot proceed); anywhere else it is simply
 * waiting. "Blocks N" is said whenever the card holds others back.
 */
export function CardDependencyWords({
  card,
  inActiveColumn,
}: {
  card: Card;
  inActiveColumn: boolean;
}) {
  const { t } = useTranslation();
  const status = card.dependency_status ?? "ready";
  const dependsOn = card.depends_on_count ?? 0;
  const blocks = card.blocks_count ?? 0;

  return (
    <>
      {status === "blocked" ? (
        inActiveColumn ? (
          <StatusLabel kind="failure" className="text-xs">
            {t("kanban.board.card.blockedBy", { count: dependsOn })}
          </StatusLabel>
        ) : (
          <span className={cn(FACET, "text-xs font-semibold text-ink-2")}>
            <Lock aria-hidden className="size-[14px] shrink-0" />
            {t("kanban.board.card.waitsFor", { count: dependsOn })}
          </span>
        )
      ) : null}
      {status === "unblocked" && dependsOn > 0 ? (
        <span className={cn(FACET, "text-xs text-muted-foreground")}>
          <Link2 aria-hidden className="size-[14px] shrink-0" />
          {t("kanban.board.card.dependenciesMet", { count: dependsOn })}
        </span>
      ) : null}
      {blocks > 0 ? (
        <span className={cn(FACET, "text-xs text-muted-foreground")}>
          {t("kanban.board.card.blocks", { count: blocks })}
        </span>
      ) : null}
    </>
  );
}
