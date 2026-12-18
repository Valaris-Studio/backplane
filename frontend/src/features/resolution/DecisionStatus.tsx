// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { StatusLabel } from "@/components/signal";
import { outcomeAttribution, type Decision } from "./api";

// Only an open request addressed to the person is lit; everything else reads in ink.
export function DecisionStatus({ item, owner, className }: { item: Decision; owner: string; className?: string }) {
  const { t } = useTranslation();
  if (item.outcome)
    return (
      <StatusLabel kind="done" className={className}>
        {outcomeAttribution(item, t)}
      </StatusLabel>
    );
  if (item.board_frozen)
    return (
      <StatusLabel kind="idle" className={className}>
        {t("decision.frozen")}
      </StatusLabel>
    );
  if (item.responder_id === owner)
    return (
      <StatusLabel kind="waiting" className={className}>
        {t("resolution.statusWaitingOnYou")}
      </StatusLabel>
    );
  return (
    <StatusLabel kind="idle" className={className}>
      {t("resolution.statusNoAnswerYet")}
    </StatusLabel>
  );
}
