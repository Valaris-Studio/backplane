// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import i18n from "@/i18n/config";

type DateInput = Date | number | string;

export interface FormattedNumberSegments {
  prefix: string;
  number: string;
  suffix: string;
}

const NUMERIC_PART_TYPES = new Set<Intl.NumberFormatPartTypes>([
  "integer",
  "group",
  "decimal",
  "fraction",
  "nan",
  "infinity",
]);

function applicationLocale(): string {
  return i18n.resolvedLanguage ?? i18n.language ?? "en";
}

function splitNumberSegments(
  formatter: Intl.NumberFormat,
  value: number,
): FormattedNumberSegments {
  const parts = formatter.formatToParts(value);
  const firstNumericPart = parts.findIndex((part) =>
    NUMERIC_PART_TYPES.has(part.type),
  );
  let lastNumericPart = parts.length - 1;
  while (lastNumericPart >= 0) {
    const part = parts[lastNumericPart];
    if (part && NUMERIC_PART_TYPES.has(part.type)) break;
    lastNumericPart -= 1;
  }

  if (firstNumericPart === -1) {
    return { prefix: "", number: formatter.format(value), suffix: "" };
  }

  return {
    prefix: parts
      .slice(0, firstNumericPart)
      .map((part) => part.value)
      .join(""),
    number: parts
      .slice(firstNumericPart, lastNumericPart + 1)
      .map((part) => part.value)
      .join(""),
    suffix: parts
      .slice(lastNumericPart + 1)
      .map((part) => part.value)
      .join(""),
  };
}

export function formatNumber(
  value: number | bigint,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(applicationLocale(), options).format(value);
}

export function formatPercentage(
  ratio: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(applicationLocale(), {
    ...options,
    style: "percent",
  }).format(ratio);
}

export function formatPercentageSegments(
  ratio: number,
  options?: Intl.NumberFormatOptions,
): FormattedNumberSegments {
  const formatter = new Intl.NumberFormat(applicationLocale(), {
    ...options,
    style: "percent",
  });
  return splitNumberSegments(formatter, ratio);
}

export function formatUsd(
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(applicationLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    ...options,
    style: "currency",
    currency: "USD",
  }).format(value);
}

export function formatUsdSegments(
  value: number,
  options?: Intl.NumberFormatOptions,
): FormattedNumberSegments {
  const formatter = new Intl.NumberFormat(applicationLocale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    ...options,
    style: "currency",
    currency: "USD",
  });
  return splitNumberSegments(formatter, value);
}

export function createDateTimeFormatter(
  options?: Intl.DateTimeFormatOptions,
  resolvedLocale: string = applicationLocale(),
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(resolvedLocale, options);
}

export function formatDate(
  value: DateInput,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Date(value).toLocaleDateString(applicationLocale(), options);
}

export function formatTime(
  value: DateInput,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Date(value).toLocaleTimeString(applicationLocale(), options);
}

export function formatDateTime(
  value: DateInput,
  options?: Intl.DateTimeFormatOptions,
): string {
  return new Date(value).toLocaleString(applicationLocale(), options);
}

/** A whole number of units from now, in words: "5 minutes ago", "yesterday". */
export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
): string {
  return new Intl.RelativeTimeFormat(applicationLocale(), {
    numeric: "auto",
  }).format(value, unit);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${formatNumber(bytes)} B`;
  const unitOptions = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
  if (bytes < 1024 * 1024)
    return `${formatNumber(bytes / 1024, unitOptions)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${formatNumber(bytes / (1024 * 1024), unitOptions)} MB`;
  return `${formatNumber(bytes / (1024 * 1024 * 1024), unitOptions)} GB`;
}

export function formatDuration(seconds: number): string {
  if (seconds < 60)
    return `${formatNumber(seconds, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}s`;
  const minutes = Math.floor(seconds / 60);
  const remainderSeconds = Math.round(seconds % 60);
  return `${formatNumber(minutes)}m ${formatNumber(remainderSeconds)}s`;
}

/** A byte size as a figure for the data face, which never carries thousands separators. */
export function formatByteFigure(bytes: number): string {
  const ungrouped = { useGrouping: false } as const;
  if (bytes < 1024) return `${formatNumber(bytes, ungrouped)} B`;
  const units = ["KB", "MB", "GB"] as const;
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${formatNumber(value, { ...ungrouped, minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${units[unit]}`;
}

/** The short form of formatRelativeTime: "hace 12 min", "ayer", "hace 9 d". */
export function formatRelativeTimeShort(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
): string {
  return new Intl.RelativeTimeFormat(applicationLocale(), {
    numeric: "auto",
    style: "short",
  }).format(value, unit);
}

/**
 * Midnights between two instants on the person's own calendar: 1 is "yesterday" and
 * 2 "the day before", whatever the hours (25 hours can be 2, 47 hours can be 1).
 * Pass the result to a relative formatter's "day" unit instead of floor(hours / 24).
 */
export function calendarDaysBetween(earlier: Date, later: Date): number {
  const localMidnight = (instant: Date) =>
    new Date(instant.getFullYear(), instant.getMonth(), instant.getDate()).getTime();
  // Rounded: a daylight-saving day is 23 or 25 hours long.
  return Math.round((localMidnight(later) - localMidnight(earlier)) / 86_400_000);
}

/** "A, B and C" (or "A, B or C") in the product's language. */
export function formatList(
  items: readonly string[],
  type: "conjunction" | "disjunction" = "conjunction",
): string {
  return new Intl.ListFormat(applicationLocale(), { style: "long", type }).format(items);
}

const HAS_ZONE_MARKER = /[zZ]$|[+-]\d{2}:?\d{2}$/;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// A bare "2026-12-11" is a calendar day, so it is that day in the person's zone (as
// parseDueDate reads due dates), never UTC midnight, which west of Greenwich is the day
// before. Date-times from naive Postgres columns carry no zone but are UTC.
function toInstant(value: DateInput): Date {
  if (typeof value !== "string") return new Date(value);
  const calendar = CALENDAR_DATE.exec(value);
  if (calendar) return new Date(Number(calendar[1]), Number(calendar[2]) - 1, Number(calendar[3]));
  return new Date(HAS_ZONE_MARKER.test(value) ? value : `${value}Z`);
}

export interface WhenOptions {
  /** The moment to measure from; the current time by default. */
  now?: Date | number;
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const RELATIVE_DAYS = 30;

/**
 * The one way to say when, as the comps do: "hace 12 min", "hace 1 h", "ayer" (only the
 * previous calendar day), "hace 3 d", and past 30 days the short date of formatShortDate.
 * Ahead of now it reads "dentro de 2 h", "mañana". Empty for a value that is not a date.
 */
export function formatWhen(value: DateInput, { now = Date.now() }: WhenOptions = {}): string {
  const at = toInstant(value);
  if (Number.isNaN(at.getTime())) return "";
  const reference = new Date(now);
  const delta = at.getTime() - reference.getTime();
  const sign = delta < 0 ? -1 : 1;
  const elapsed = Math.abs(delta);
  if (elapsed < MINUTE_MS) return formatRelativeTimeShort(0, "second");
  if (elapsed < HOUR_MS) return formatRelativeTimeShort(sign * Math.floor(elapsed / MINUTE_MS), "minute");
  if (elapsed < DAY_MS) return formatRelativeTimeShort(sign * Math.floor(elapsed / HOUR_MS), "hour");
  const days = sign < 0 ? calendarDaysBetween(at, reference) : calendarDaysBetween(reference, at);
  if (days <= RELATIVE_DAYS) return formatRelativeTimeShort(sign * days, "day");
  return formatShortDate(at, { now: reference });
}

/** "16 oct"; "16 oct 2025" when it is not the current year. Empty for a value that is not a date. */
export function formatShortDate(value: DateInput, { now = Date.now() }: WhenOptions = {}): string {
  const at = toInstant(value);
  if (Number.isNaN(at.getTime())) return "";
  const sameYear = at.getFullYear() === new Date(now).getFullYear();
  return formatDate(at, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

export interface ExactDateTimeOptions {
  /** For screens where the moment itself is the datum: an execution's start and end, receipts, log lines. */
  seconds?: boolean;
}

/**
 * The exact moment behind formatWhen, for its hover title and visually hidden text:
 * "16 oct 2026, 14:05", or "16 oct 2026, 14:05:09" with `seconds`.
 */
export function formatExactDateTime(value: DateInput, { seconds = false }: ExactDateTimeOptions = {}): string {
  const at = toInstant(value);
  if (Number.isNaN(at.getTime())) return "";
  return formatDateTime(at, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" as const } : {}),
  });
}
