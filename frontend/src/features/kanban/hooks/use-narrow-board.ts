// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMediaQuery } from "@/hooks/use-media-query";

// Below this the board shows one column at a time and folds its head controls.
export const NARROW_BOARD_QUERY = "(max-width: 767px)";

export function useNarrowBoard(): boolean {
  return useMediaQuery(NARROW_BOARD_QUERY);
}
