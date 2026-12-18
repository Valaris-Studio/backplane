// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { StatusLabel } from "@/components/signal";
import { buildCardLink } from "../../utils/card-link";
import { sheetGroupHeading, sheetLink, sheetMarginGroup, sheetMarginLabel } from "./sheet-styles";
import type { CardDependenciesView, CardDependencyRead } from "@/types/kanban";

export function isDependencyMet(dependency: CardDependencyRead): boolean {
  return dependency.satisfied !== undefined ? dependency.satisfied : dependency.depends_on_column_type === "done";
}

interface Props {
  slug: string;
  boardId: string;
  /** Undefined while a card that has dependency links is still reading them. */
  dependencies: CardDependenciesView | undefined;
  blocked: boolean;
  /** Opens the Related tab on the list of cards this one blocks. */
  onShowBlocked: () => void;
}

export function CardSheetBlockers({ slug, boardId, dependencies, blocked, onShowBlocked }: Props) {
  const { t } = useTranslation();
  const headingId = useId();
  const dependsOn = dependencies?.depends_on ?? [];
  const unmet = dependsOn.filter((dependency) => !isDependencyMet(dependency));
  const blocks = dependencies?.blocks ?? [];
  return (
    <div role="group" aria-labelledby={headingId} className={sheetMarginGroup}>
      <h3 id={headingId} className={`${sheetGroupHeading} ${sheetMarginLabel}`}>{t("cards.sheet.blockers")}</h3>
      {/* Tracks start at zero, not at their content's width, so a long title wraps inside the margin. */}
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-[6px] text-small">
        {unmet.length > 0 ? (
          <>
            <StatusLabel kind="failure">{t("cards.sheet.waitsFor", { n: unmet.length })}</StatusLabel>
            <ul role="list" className="grid w-full grid-cols-[minmax(0,1fr)] gap-[4px]">
              {unmet.map((dependency) => (
                <li key={dependency.depends_on_card_id} className="min-w-0">
                  {/* A plain anchor keeps middle-click; a normal click is captured by the sheet and
                      swaps it to that card in place. */}
                  <a
                    href={buildCardLink({ slug, boardId, cardId: dependency.depends_on_card_id })}
                    className={`${sheetLink} [overflow-wrap:anywhere]`}
                  >
                    {dependency.depends_on_title ?? dependency.depends_on_card_id}
                  </a>
                </li>
              ))}
            </ul>
          </>
        ) : blocked ? (
          <StatusLabel kind="failure">{t("cards.sheet.blocked")}</StatusLabel>
        ) : dependsOn.length > 0 ? (
          <StatusLabel kind="done">{t("cards.sheet.dependenciesMet")}</StatusLabel>
        ) : null}
        {blocks.length > 0 && (
          <span className="inline-flex items-center gap-[7px] text-ink-2">
            <Lock aria-hidden className="size-[14px] text-muted-foreground" />
            <button type="button" className={sheetLink} onClick={onShowBlocked}>
              {t("cards.sheet.blocksCount", { n: blocks.length })}
            </button>
          </span>
        )}
        {dependencies && dependsOn.length === 0 && blocks.length === 0 && !blocked && (
          <span className="text-muted-foreground">{t("cards.sheet.noDependencies")}</span>
        )}
      </div>
    </div>
  );
}
