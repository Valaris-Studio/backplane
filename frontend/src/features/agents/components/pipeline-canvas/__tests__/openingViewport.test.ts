// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  CANVAS_EDGE_GAP_PX,
  LEGIBLE_ZOOM,
  contentBounds,
  openingViewport,
} from "../openingViewport";

// The demo pipeline as laid out: two runner lanes over a lane of five roles in a row.
const LANES = [
  { position: { x: 0, y: 0 }, width: 216, height: 56 },
  { position: { x: 0, y: 84 }, width: 216, height: 56 },
  { position: { x: 0, y: 168 }, width: 1016, height: 196 },
];

describe("contentBounds", () => {
  it("spans the top-level lanes, which hold everything else", () => {
    expect(contentBounds(LANES)).toEqual({ width: 1016, height: 364 });
  });
});

describe("openingViewport", () => {
  it("puts the floor where a 13.5px node name reads at 12px", () => {
    expect(LEGIBLE_ZOOM * 13.5).toBeCloseTo(12, 5);
  });

  it("fits the whole graph when the fit keeps names at 12px or more (1280: five roles in a row)", () => {
    const view = openingViewport(contentBounds(LANES), { width: 940, height: 487 });
    expect(view.zoom).toBeLessThan(1);
    expect(view.zoom).toBeGreaterThanOrEqual(LEGIBLE_ZOOM);
    // Every pixel of the widest lane is on screen, centred across, top-aligned.
    expect(view.x).toBeGreaterThanOrEqual(CANVAS_EDGE_GAP_PX - 0.5);
    expect(view.x + 1016 * view.zoom).toBeLessThanOrEqual(940 - CANVAS_EDGE_GAP_PX + 0.5);
    expect(view.y).toBe(CANVAS_EDGE_GAP_PX);
  });

  it("never enlarges a small graph past 1:1", () => {
    const view = openingViewport({ width: 400, height: 200 }, { width: 1100, height: 487 });
    expect(view.zoom).toBe(1);
    expect(view.x).toBeCloseTo((1100 - 400) / 2, 5);
    expect(view.y).toBe(CANVAS_EDGE_GAP_PX);
  });

  it("opens at 1:1 from the top left, for panning, when fitting would go below the floor (390)", () => {
    const view = openingViewport(contentBounds(LANES), { width: 356, height: 390 });
    expect(view).toEqual({ x: CANVAS_EDGE_GAP_PX, y: CANVAS_EDGE_GAP_PX, zoom: 1 });
  });

  it("treats a graph too tall to fit legibly the same way, even when its width would fit", () => {
    const view = openingViewport({ width: 600, height: 2000 }, { width: 1100, height: 487 });
    expect(view).toEqual({ x: CANVAS_EDGE_GAP_PX, y: CANVAS_EDGE_GAP_PX, zoom: 1 });
  });
});
