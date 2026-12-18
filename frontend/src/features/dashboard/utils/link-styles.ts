// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Loose links and link-styled buttons on the panel: underlined on the 3:1 control
// boundary, so they read as links by shape as well as by ink.
export const INLINE_LINK =
  "cursor-pointer rounded-sm underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 ease-out hover:text-foreground hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// A standalone link or button (not one inside a sentence) is 44px square at least to a
// finger (ENCARGO 29.6). As comp 06 does for its section links, the negative block margin
// keeps the line's own height: the target grows, the rhythm does not.
export const TOUCH_TARGET =
  "pointer-coarse:inline-flex pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] pointer-coarse:items-center pointer-coarse:justify-center pointer-coarse:-my-[12px]";

// The 28px × that dismisses a line: 44px square to a finger, without pushing the line apart.
export const DISMISS_TOUCH_TARGET = "pointer-coarse:size-[44px] pointer-coarse:-my-[8px]";

// A link inside a sentence may stay inline, but its hit area is 24px tall to a finger:
// vertical padding on an inline box grows the target without moving the line.
export const INLINE_TOUCH_TARGET = "pointer-coarse:py-[3px]";
