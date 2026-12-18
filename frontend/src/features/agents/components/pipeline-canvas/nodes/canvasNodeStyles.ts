// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Node geometry is fixed by canvasLayout: a collapsed role is 184 by 60px (a
// 33px name line over a 27px line of chips and actions). The canvas may open
// at the legibility floor (about 0.89, see openingViewport), so controls inside
// a role node are 27px: they still draw at the 24px minimum target (WCAG 2.5.8)
// at that scale. The tree view offers every one of these actions at full size.
// The runner lane header is 44px tall, so its controls reach 44px on touch (the
// layout widens the lane for them).
const ICON_CONTROL =
  "inline-flex shrink-0 items-center justify-center rounded-[var(--radius-cap)] text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const CANVAS_ICON_BUTTON = `${ICON_CONTROL} size-[27px] [&_svg]:size-[14px]`;

export const LANE_ICON_BUTTON = `${ICON_CONTROL} size-[30px] pointer-coarse:size-[44px] [&_svg]:size-[16px]`;
