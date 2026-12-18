// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { midRowCutHeight } from "../mid-row-cut";

// Rows 44px tall with a 2px gap, starting at the list's top (y = 100).
const rows = Array.from({ length: 10 }, (_, index) => ({ top: 100 + index * 46, bottom: 144 + index * 46 }));

describe("midRowCutHeight", () => {
  it("leaves a list that fits alone", () => {
    expect(midRowCutHeight({ top: 100, bottom: 600 }, rows)).toBeUndefined();
  });

  it("leaves a cut that already falls across a row", () => {
    // The fourth row spans 238..282; a bottom at 266 shows 64% of it.
    expect(midRowCutHeight({ top: 100, bottom: 266 }, rows)).toBeUndefined();
  });

  it("moves a cut that falls in the gap between rows up, across the last row shown", () => {
    // Bottom 237: the third row (192..236) is whole and the fourth is not shown at all.
    expect(midRowCutHeight({ top: 100, bottom: 237 }, rows)).toBeCloseTo(192 + 44 * 0.7 - 100);
  });

  it("moves a cut that shows almost all of a row up across that row", () => {
    // Bottom 281 shows 43 of the fourth row's 44px.
    expect(midRowCutHeight({ top: 100, bottom: 281 }, rows)).toBeCloseTo(238 + 44 * 0.7 - 100);
  });
});
