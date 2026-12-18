// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { RecencyTrack, RecencyTrackScale, Row, RowList } from "@/components/signal";
import { formatRelativeTime } from "@/lib/format";
import { Specimen } from "./Specimen";

const HOURS_PER_UNIT = { minute: 1 / 60, hour: 1, day: 24, month: 720 } as const;

// One age per track segment, plus one past the clamp.
const SPECIMEN_AGES = [
  { value: 12, unit: "minute" },
  { value: 5, unit: "hour" },
  { value: 3, unit: "day" },
  { value: 23, unit: "day" },
  { value: 2, unit: "month" },
  { value: 4, unit: "month" },
  { value: 8, unit: "month" },
] as const;

const SPECIMEN_ID = "signal-recency-track";
const TRACK_COLUMNS = "grid-cols-[minmax(0,1fr)_240px] gap-x-[20px]";
const ROW_LINK = `grid ${TRACK_COLUMNS} items-center text-small focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring`;

export function RecencyTrackSpecimen() {
  const { t } = useTranslation();
  const [now] = useState(() => new Date());

  return (
    <Specimen id={SPECIMEN_ID} title={t("signal.gallery.track.title")}>
      <div className="max-w-[520px]">
        <div className={`grid ${TRACK_COLUMNS} items-end border-b border-border pb-[8px] text-fine font-semibold text-ink-2`}>
          <span>{t("signal.gallery.track.lastActivity")}</span>
          <RecencyTrackScale />
        </div>
        <RowList aria-label={t("signal.gallery.track.title")}>
          {SPECIMEN_AGES.map(({ value, unit }) => (
            <Row key={`${value}-${unit}`}>
              <a
                href={`#${SPECIMEN_ID}`}
                className={`${ROW_LINK} text-ink-2`}
              >
                <span className="tabular-nums">{formatRelativeTime(-value, unit)}</span>
                <RecencyTrack at={new Date(now.getTime() - value * HOURS_PER_UNIT[unit] * 3_600_000)} now={now} />
              </a>
            </Row>
          ))}
          <Row>
            <a
              href={`#${SPECIMEN_ID}`}
              className={`${ROW_LINK} text-muted-foreground`}
            >
              <span>{t("signal.gallery.track.noActivity")}</span>
              <RecencyTrack at={null} now={now} />
            </a>
          </Row>
        </RowList>
      </div>
    </Specimen>
  );
}
