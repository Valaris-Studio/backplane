// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { MouseEvent } from "react";

/** A primary click with no modifier: the list opens the note in place. Anything else is the browser's. */
export function isPlainActivation(event: MouseEvent<HTMLElement>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}
