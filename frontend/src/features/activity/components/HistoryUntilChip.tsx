// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import {
  CALENDAR_DAY_TIME_ZONE,
  calendarDayToUtcDate,
} from "@/lib/calendar-day";
import { formatDate } from "@/lib/format";

interface HistoryUntilChipProps {
  /** The `?until=` day the list runs up to, already validated. */
  untilDay: string;
  /** Where dismissing it goes: the same History without the day. */
  latestHref: string;
}

export function HistoryUntilChip({ untilDay, latestHref }: HistoryUntilChipProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <p className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 py-0.5 pl-3 pr-1 text-xs font-semibold text-primary">
      {t("activity.history.upTo", {
        date: formatDate(calendarDayToUtcDate(untilDay), {
          month: "short",
          day: "numeric",
          timeZone: CALENDAR_DAY_TIME_ZONE,
        }),
      })}
      <button
        type="button"
        aria-label={t("activity.history.clearUpTo")}
        title={t("activity.history.clearUpTo")}
        onClick={() => void navigate(latestHref)}
        className="grid size-5 place-items-center rounded-full hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </p>
  );
}
