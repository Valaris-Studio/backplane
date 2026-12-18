// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Trans, useTranslation } from "react-i18next";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Lamp, Row, RowList, StatusLabel, type LampKind } from "@/components/signal";
import type { StuckReason, StuckReasonKey } from "../utils/stuckReasons";

// Maps the StuckReason's internal key to the matching kanban.stuckReasons.*
// tooltip leaf. Keeping the map explicit avoids silently authoring tooltips
// against typos when new reason keys are added. Exported so the i18n contract
// tests can hold every entry to the locale files.
export const REASON_TOOLTIP_KEY: Record<StuckReasonKey, string> = {
  blockedColumn: "kanban.stuckReasons.blockedColumn",
  needsAdvisor: "kanban.stuckReasons.needsAdvisor",
  noHero: "kanban.stuckReasons.noHero",
  awaitingPrompt: "kanban.stuckReasons.awaitingPrompt",
  requestChanges: "kanban.stuckReasons.requestChanges",
  recentFailures: "kanban.stuckReasons.recentFailures",
  stale: "kanban.stuckReasons.stale",
};

interface Props {
  reasons: StuckReason[];
  // Whether the card is in a "terminal" state (Done) where reasons are
  // irrelevant. If true, the panel renders nothing — we don't pretend an
  // unfinished card exists when the user has already shipped.
  suppressed?: boolean;
}

// Whether a reason is a failure or a wait on a person decides its lamp; the word always comes with it.
const REASON_LAMP: Record<StuckReasonKey, LampKind> = {
  blockedColumn: "failure",
  recentFailures: "failure",
  needsAdvisor: "waiting",
  noHero: "waiting",
  awaitingPrompt: "waiting",
  requestChanges: "waiting",
  stale: "idle",
};

export function StuckReasonsPanel({ reasons, suppressed = false }: Props) {
  const { t } = useTranslation();

  if (suppressed) return null;

  return (
    <div className="grid gap-[6px]">
      <h3 className="font-display text-section font-semibold tracking-[-0.005em] text-foreground">
        {t("agentic.card.stuckTitle")}
      </h3>
      {reasons.length > 0 && (
        <p className="text-small text-ink-2">{t("agentic.card.stuckHint")}</p>
      )}

      {reasons.length === 0 ? (
        <StatusLabel kind="done" className="text-small">{t("agentic.card.stuckAllClear")}</StatusLabel>
      ) : (
        <RowList className="border-t border-border">
          {reasons.map((reason) => {
            const titleKey = `agentic.card.reason${toPascal(reason.key)}.title`;
            const bodyKey = `agentic.card.reason${toPascal(reason.key)}.body`;
            return (
              <Row key={reason.key} className="grid-cols-[auto_minmax(0,1fr)] gap-x-[10px] py-[10px]">
                <Lamp kind={REASON_LAMP[reason.key]} className="mt-[4px] text-small" />
                <div className="grid gap-[2px]">
                  <RichTooltip i18nKey={REASON_TOOLTIP_KEY[reason.key]} side="top" className="justify-self-start">
                    <p className="text-body font-semibold text-foreground">
                      {t(titleKey, reason.values ?? {})}
                    </p>
                  </RichTooltip>
                  <p className="text-small text-ink-2">
                    {/* A true identifier (a label, a setting) is marked <id> in the copy and set
                        in the data face, never between backticks. */}
                    <Trans
                      i18nKey={bodyKey}
                      values={reason.values ?? {}}
                      components={{ id: <span className="font-data text-figure text-foreground" /> }}
                    />
                  </p>
                </div>
              </Row>
            );
          })}
        </RowList>
      )}
    </div>
  );
}

// i18n keys live as `reasonBlockedColumn` / `reasonNoHero` etc. StuckReasonKey
// is camelCase already (`blockedColumn`); this just capitalises the first
// letter so we can compose `reason${Key}` without duplicating the literal set.
function toPascal(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}
