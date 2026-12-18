// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, afterEach, describe, expect, it } from "vitest";
import i18n from "@/i18n/config";
import { formatExactDateTime, formatShortDate, formatWhen } from "../format";

// Local wall-clock times: "ayer" and "the current year" belong to the person's calendar.
const local = (month: number, day: number, hour: number, minute = 0, second = 0, year = 2026) =>
  new Date(year, month - 1, day, hour, minute, second);
// Wednesday 9 December, just after midnight, and the same day just before the next one.
const EARLY = local(12, 9, 0, 30);
const LATE = local(12, 9, 23, 30);

type Locale = "es" | "en" | "pt-BR";
const EXPECTED: Record<Locale, Record<string, string>> = {
  es: {
    seconds59: "ahora", minute1: "hace 1 min", minutes59: "hace 59 min", hourAcrossMidnight: "hace 1 h",
    hours23: "hace 23 h", twoMidnightsIn25h: "anteayer", oneMidnightIn47h: "ayer", days29: "hace 29 d",
    days31: "8 nov", previousYear: "16 oct 2025", tomorrow: "mañana", inThreeDays: "dentro de 3 d",
    shortSameYear: "16 oct", shortPreviousYear: "16 oct 2025", exact: "16 oct 2026, 14:05",
    exactSeconds: "16 oct 2026, 14:05:09",
  },
  en: {
    seconds59: "now", minute1: "1 min. ago", minutes59: "59 min. ago", hourAcrossMidnight: "1 hr. ago",
    hours23: "23 hr. ago", twoMidnightsIn25h: "2 days ago", oneMidnightIn47h: "yesterday", days29: "29 days ago",
    days31: "Nov 8", previousYear: "Oct 16, 2025", tomorrow: "tomorrow", inThreeDays: "in 3 days",
    shortSameYear: "Oct 16", shortPreviousYear: "Oct 16, 2025", exact: "Oct 16, 2026, 02:05 PM",
    exactSeconds: "Oct 16, 2026, 02:05:09 PM",
  },
  "pt-BR": {
    seconds59: "agora", minute1: "há 1 min.", minutes59: "há 59 min.", hourAcrossMidnight: "há 1 h",
    hours23: "há 23 h", twoMidnightsIn25h: "anteontem", oneMidnightIn47h: "ontem", days29: "há 29 dias",
    days31: "8 de nov.", previousYear: "16 de out. de 2025", tomorrow: "amanhã", inThreeDays: "em 3 dias",
    shortSameYear: "16 de out.", shortPreviousYear: "16 de out. de 2025", exact: "16 de out. de 2026, 14:05",
    exactSeconds: "16 de out. de 2026, 14:05:09",
  },
};

afterAll(async () => {
  await i18n.changeLanguage("en");
});

describe.each(Object.keys(EXPECTED) as Locale[])("when, in %s", (locale) => {
  const expected = EXPECTED[locale];
  const when = async (at: Date, now: Date) => {
    await i18n.changeLanguage(locale);
    return formatWhen(at, { now });
  };

  it("says now under a minute, then minutes, then hours under a day", async () => {
    expect(await when(local(12, 9, 0, 29, 1), EARLY)).toBe(expected.seconds59);
    expect(await when(local(12, 9, 0, 29), EARLY)).toBe(expected.minute1);
    expect(await when(local(12, 8, 23, 31), EARLY)).toBe(expected.minutes59);
    expect(await when(local(12, 8, 23, 30), EARLY)).toBe(expected.hourAcrossMidnight);
    expect(await when(local(12, 8, 1, 30), EARLY)).toBe(expected.hours23);
  });

  it("counts calendar days past a day, so yesterday is only the previous calendar day", async () => {
    expect(await when(local(12, 7, 23, 30), EARLY)).toBe(expected.twoMidnightsIn25h);
    expect(await when(local(12, 8, 0, 30), LATE)).toBe(expected.oneMidnightIn47h);
  });

  it("stays relative through 29 days and turns into a short date at 31", async () => {
    expect(await when(local(11, 10, 0, 30), EARLY)).toBe(expected.days29);
    expect(await when(local(11, 8, 0, 30), EARLY)).toBe(expected.days31);
  });

  it("adds the year only for another year", async () => {
    expect(await when(local(10, 16, 12, 0, 0, 2025), EARLY)).toBe(expected.previousYear);
  });

  it("says what is ahead the same way", async () => {
    expect(await when(local(12, 10, 9), EARLY)).toBe(expected.tomorrow);
    expect(await when(local(12, 12, 9), EARLY)).toBe(expected.inThreeDays);
  });

  it("gives the short date alone, and the exact date and time", async () => {
    await i18n.changeLanguage(locale);
    expect(formatShortDate(local(10, 16, 9), { now: EARLY })).toBe(expected.shortSameYear);
    expect(formatShortDate(local(10, 16, 9, 0, 0, 2025), { now: EARLY })).toBe(expected.shortPreviousYear);
    expect(formatExactDateTime(local(10, 16, 14, 5))).toBe(expected.exact);
  });

  it("keeps the seconds when the moment itself is the datum, and only when asked", async () => {
    await i18n.changeLanguage(locale);
    const moment = local(10, 16, 14, 5, 9);
    expect(formatExactDateTime(moment, { seconds: true })).toBe(expected.exactSeconds);
    expect(formatExactDateTime(moment, { seconds: false })).toBe(expected.exact);
    expect(formatExactDateTime(moment)).toBe(expected.exact);
  });
});

describe("when, from API values", () => {
  it("reads a timestamp without a zone as UTC, like the API's naive columns", async () => {
    await i18n.changeLanguage("en");
    expect(formatWhen("2026-12-08T23:30:00", { now: Date.UTC(2026, 11, 9, 0, 30) })).toBe("1 hr. ago");
    expect(formatWhen("2026-12-08T23:30:00Z", { now: Date.UTC(2026, 11, 9, 0, 30) })).toBe("1 hr. ago");
  });

  describe("a bare calendar date is a local day, a naive date-time stays UTC", () => {
    const originalZone = process.env.TZ;
    afterEach(() => {
      if (originalZone === undefined) delete process.env.TZ;
      else process.env.TZ = originalZone;
    });

    it.each(["America/Los_Angeles", "Asia/Tokyo"])("reads 2026-12-11 as 11 December itself in %s", async (zone) => {
      process.env.TZ = zone;
      await i18n.changeLanguage("en");
      expect(formatShortDate("2026-12-11", { now: new Date(2026, 11, 20) })).toBe("Dec 11");
      expect(formatWhen("2026-12-11", { now: new Date(2026, 11, 12, 9) })).toBe("yesterday");
      expect(formatExactDateTime("2026-12-11")).toBe("Dec 11, 2026, 12:00 AM");
    });

    it("keeps a naive API date-time in UTC, so west of Greenwich 02:00 is still the day before", async () => {
      process.env.TZ = "America/Los_Angeles";
      await i18n.changeLanguage("en");
      expect(formatShortDate("2026-12-11T02:00:00", { now: new Date(2026, 11, 20) })).toBe("Dec 10");
    });
  });

  it("returns nothing for a value that is not a date", () => {
    expect(formatWhen("not a date")).toBe("");
    expect(formatShortDate("not a date")).toBe("");
    expect(formatExactDateTime("not a date")).toBe("");
  });
});
