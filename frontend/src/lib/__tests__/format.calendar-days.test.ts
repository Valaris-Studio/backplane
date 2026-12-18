// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { calendarDaysBetween } from "../format";

// Local wall-clock times: the person's own calendar decides what "yesterday" is.
const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

describe("calendarDaysBetween", () => {
  it("is 0 within the same calendar day", () => {
    expect(calendarDaysBetween(local(9, 0, 5), local(9, 23, 55))).toBe(0);
  });

  it("is 1 across one midnight, however few hours passed", () => {
    expect(calendarDaysBetween(local(8, 23, 30), local(9, 0, 30))).toBe(1);
  });

  it("is 2 for 25 hours that cross two midnights", () => {
    expect(calendarDaysBetween(local(7, 23, 30), local(9, 0, 30))).toBe(2);
  });

  it("is 1 for 47 hours that cross one midnight", () => {
    expect(calendarDaysBetween(local(8, 0, 30), local(9, 23, 30))).toBe(1);
  });

  it("is 2 for 47 hours from Monday morning to Wednesday morning", () => {
    expect(calendarDaysBetween(local(7, 8), local(9, 7))).toBe(2);
  });

  it("counts whole days across a month boundary", () => {
    expect(calendarDaysBetween(new Date(2026, 10, 30, 12), local(2, 12))).toBe(2);
  });
});
