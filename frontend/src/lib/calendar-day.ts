// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// A calendar day is a zone-less `YYYY-MM-DD` string. It is read as UTC midnight
// and must be formatted with `timeZone: "UTC"` (see CALENDAR_DAY_TIME_ZONE):
// passing it through the machine's zone shows the previous day west of
// Greenwich.

const CALENDAR_DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export const CALENDAR_DAY_TIME_ZONE = "UTC";

function calendarDayParts(day: string) {
  const match = CALENDAR_DAY_PATTERN.exec(day);
  if (!match) return null;
  const [year, month, dayOfMonth] = match.slice(1).map(Number) as [
    number,
    number,
    number,
  ];
  const utc = new Date(Date.UTC(year, month - 1, dayOfMonth));
  // Date rolls "2026-13-45" over instead of rejecting it.
  const realDate =
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === dayOfMonth;
  return realDate ? { year, month, dayOfMonth, utc } : null;
}

export function isCalendarDay(day: string): boolean {
  return calendarDayParts(day) !== null;
}

/** UTC midnight of the day. Format the result with `timeZone: "UTC"` only. */
export function calendarDayToUtcDate(day: string): Date {
  return calendarDayParts(day)?.utc ?? new Date(Number.NaN);
}

export function isWeekendCalendarDay(day: string): boolean {
  const weekday = calendarDayToUtcDate(day).getUTCDay();
  return weekday === 0 || weekday === 6;
}

// A real date outside these years is still no usable bound: 9999-12-31 would
// end at "+010000-01-01", which no API takes as a timestamp.
const EARLIEST_BOUND_YEAR = 1970;
const LATEST_BOUND_YEAR = 2999;

/**
 * The first instant after the day in the machine's own zone: an exclusive
 * upper bound for "everything that happened up to and including this day".
 */
export function localMidnightAfter(day: string): Date | null {
  const parts = calendarDayParts(day);
  if (!parts || parts.year < EARLIEST_BOUND_YEAR || parts.year > LATEST_BOUND_YEAR) {
    return null;
  }
  return new Date(parts.year, parts.month - 1, parts.dayOfMonth + 1);
}
