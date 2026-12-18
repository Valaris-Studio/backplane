// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { busNamespaceOf, namespaceOf } from "../hooks/useObserverEvents";
import type { ObserverFrame } from "../utils/projectObserverFrame";
import { summarizePayload } from "../utils/summarizePayload";

interface ObserverEventRowProps {
  event: ObserverFrame;
  /** The panel's render tick: the moment "when" is measured from, so it stays current. */
  now: number;
}

const JUST_NOW_SECONDS = 5;
const MINUTE_SECONDS = 60;

// A live log reads to the second while an event is under a minute old (ENCARGO section 27's
// exception for log lines); past that it says when in the product's one form.
function arrivedAgo(timestamp: string, now: number, t: TFunction): string {
  const seconds = Math.max(0, Math.floor((now - new Date(timestamp).getTime()) / 1000));
  if (Number.isNaN(seconds)) return "";
  if (seconds < JUST_NOW_SECONDS) return t("common.relative.justNow");
  if (seconds < MINUTE_SECONDS) return t("common.relative.seconds", { n: seconds });
  return formatWhen(timestamp, { now });
}

// The namespace is a word, not a coloured badge: event kinds are not states.
export function ObserverEventRow({ event, now }: ObserverEventRowProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ns = namespaceOf(event.event);
  const summary = summarizePayload(event.payload);
  const { redacted, truncated } = event.projection;
  // A log line: the second it arrived is the datum, read on hover and by assistive tech.
  const exact = formatExactDateTime(event.timestamp, { seconds: true });

  return (
    <li className="border-b border-border last:border-b-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full flex-col gap-[4px] px-[16px] py-[10px] text-left transition-colors duration-150 ease-out hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex items-baseline gap-[8px]">
          {/* Known namespaces get their translated label; anything else shows
              the raw first dot-segment as the bus emitted it, since the panel
              buffers namespaces nobody enumerated in advance. */}
          {ns ? (
            <span className="shrink-0 text-fine font-semibold text-ink-2">
              {t(`observer.namespaces.${ns}`)}
            </span>
          ) : (
            <span className="shrink-0 font-data text-fine text-ink-2">
              {busNamespaceOf(event.event)}
            </span>
          )}
          <span className="min-w-0 truncate font-data text-fine text-foreground">
            {event.event}
          </span>
          {/* The bus event_id is what you paste into a log query or a bug
              report: it is the only stable handle on a single event. */}
          <span className="ml-auto shrink-0 font-data text-fine text-muted-foreground">
            {event.event_id}
          </span>
          <time dateTime={event.timestamp} title={exact} className="shrink-0 text-fine tabular-nums text-ink-2">
            <span aria-hidden="true">{arrivedAgo(event.timestamp, now, t)}</span>
            <span className="sr-only">{exact}</span>
          </time>
        </div>
        {summary || redacted || truncated ? (
          <span className="flex min-w-0 items-baseline gap-[8px]">
            {redacted ? (
              <span className="shrink-0 text-fine font-semibold text-foreground">
                {t("observer.projection.redacted")}
              </span>
            ) : null}
            {truncated ? (
              <span className="shrink-0 text-fine font-semibold text-ink-2">
                {t("observer.projection.truncated")}
              </span>
            ) : null}
            <span className="min-w-0 truncate text-small text-ink-2">
              {summary}
            </span>
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="border-t border-border bg-surface-1 px-[16px] py-[10px]">
          <p className="mb-[4px] text-fine text-ink-2">
            {t("observer.projection.disclosure")}
          </p>
          <pre className="max-h-[192px] overflow-auto font-mono text-fine text-foreground">
            {JSON.stringify(event.payload, null, 2)}
          </pre>
        </div>
      ) : null}
    </li>
  );
}
