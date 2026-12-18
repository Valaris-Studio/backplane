// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// One look for every text-labelled control in the top bars: quiet ink, a
// fill only under the pointer, the focus ring always. Sizes are pixels on
// purpose: this project's root is 14px and its spacing step 3.08px. Under a
// coarse pointer every one is a 44px target, an icon-only one included.
export const shellUtilityClass =
  "inline-flex h-[34px] shrink-0 items-center gap-[7px] whitespace-nowrap rounded-sm px-[8px] text-small font-medium text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-[44px] pointer-coarse:min-w-[44px] [&_svg]:size-[16px] [&_svg]:shrink-0";

// Below 768px every control in a bar is a 44px touch target.
export const shellTouchTargetClass =
  "inline-flex size-[44px] shrink-0 items-center justify-center rounded-sm text-ink-2 transition-colors duration-150 ease-out hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-[20px]";
