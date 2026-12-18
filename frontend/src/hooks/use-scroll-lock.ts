// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";

// Overlays nest (a confirm over a sheet), so the lock is counted: the first
// lock saves the document's own inline values, the last release puts them back.
let lockCount = 0;
let savedOverflow = "";
let savedPaddingRight = "";

function lockDocumentScroll() {
  const root = document.documentElement;
  if (lockCount++ > 0) return;

  savedOverflow = root.style.overflow;
  savedPaddingRight = root.style.paddingRight;
  // Measured before hiding the overflow: once hidden, the scrollbar is gone
  // and the page would widen under the overlay by exactly this much.
  const scrollbarWidth = window.innerWidth - root.clientWidth;
  root.style.overflow = "hidden";
  if (scrollbarWidth > 0) {
    const ownPadding = parseFloat(window.getComputedStyle(root).paddingRight) || 0;
    root.style.paddingRight = `${ownPadding + scrollbarWidth}px`;
  }
}

function unlockDocumentScroll() {
  if (lockCount === 0 || --lockCount > 0) return;
  const root = document.documentElement;
  root.style.overflow = savedOverflow;
  root.style.paddingRight = savedPaddingRight;
}

/** Holds the document (the app's scroller) still while `active`. */
export function useScrollLock(active: boolean) {
  React.useEffect(() => {
    if (!active) return;
    lockDocumentScroll();
    return unlockDocumentScroll;
  }, [active]);
}
