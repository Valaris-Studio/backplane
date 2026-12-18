// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

interface VerticalBox {
  top: number;
  bottom: number;
}

// How much of the last, partly shown row stays visible: enough of its words
// to read through the bottom fade, with its lower edge plainly cut.
const SHOWN_SHARE = 0.7;
const ACCEPTED_SHARE = { min: 0.5, max: 0.85 };

// A list cut in the gap between two rows reads as finished. The height (from
// the list's top) that makes its visible end fall across a row instead, or
// undefined when the list fits or already ends across a row. It only ever
// shortens the list, so it never needs room the layout does not have.
export function midRowCutHeight(list: VerticalBox, rows: readonly VerticalBox[]): number | undefined {
  const cutIndex = rows.findIndex((row) => row.bottom > list.bottom + 0.5);
  if (cutIndex === -1) return undefined;
  const cut = rows[cutIndex]!;
  const rowHeight = cut.bottom - cut.top;
  const shown = (list.bottom - cut.top) / rowHeight;
  if (shown >= ACCEPTED_SHARE.min && shown <= ACCEPTED_SHARE.max) return undefined;
  const target = shown > ACCEPTED_SHARE.max ? cut : (rows[cutIndex - 1] ?? cut);
  return target.top + (target.bottom - target.top) * SHOWN_SHARE - list.top;
}
