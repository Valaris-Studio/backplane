// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// The view the pipeline canvas opens with: the whole graph when it fits
// legibly, otherwise 1:1 from the top left for panning.
//
// Node names are 13.5px, so a scale of 12 / 13.5 (about 0.89) is the smallest
// at which a name still reads at the 12px type floor. A fit at or above that
// scale shows everything at once (a desktop sees the whole graph); a fit below
// it would shrink names under the floor (a 390px screen would draw the graph at
// a third of its size), so the canvas opens at 1:1 instead and the person pans
// or asks for the whole graph with the fit control.
const NODE_NAME_PX = 13.5;
const TYPE_FLOOR_PX = 12;
export const LEGIBLE_ZOOM = TYPE_FLOOR_PX / NODE_NAME_PX;

export const CANVAS_EDGE_GAP_PX = 16;

interface Size {
  width: number;
  height: number;
}

interface LaidOutNode {
  position: { x: number; y: number };
  width?: number;
  height?: number;
}

// Lanes are laid out from (0, 0) and hold every other node, so their extent is
// the content's extent.
export function contentBounds(lanes: readonly LaidOutNode[]): Size {
  let width = 0;
  let height = 0;
  for (const lane of lanes) {
    width = Math.max(width, lane.position.x + (lane.width ?? 0));
    height = Math.max(height, lane.position.y + (lane.height ?? 0));
  }
  return { width, height };
}

export function openingViewport(content: Size, canvas: Size): { x: number; y: number; zoom: number } {
  const usableWidth = canvas.width - 2 * CANVAS_EDGE_GAP_PX;
  const usableHeight = canvas.height - 2 * CANVAS_EDGE_GAP_PX;
  const fitZoom = Math.min(
    1,
    usableWidth / Math.max(content.width, 1),
    usableHeight / Math.max(content.height, 1),
  );

  if (fitZoom < LEGIBLE_ZOOM) {
    return { x: CANVAS_EDGE_GAP_PX, y: CANVAS_EDGE_GAP_PX, zoom: 1 };
  }
  return {
    x: (canvas.width - content.width * fitZoom) / 2,
    y: CANVAS_EDGE_GAP_PX,
    zoom: fitZoom,
  };
}
