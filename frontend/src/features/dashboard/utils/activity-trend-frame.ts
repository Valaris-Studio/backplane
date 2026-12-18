// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useLayoutEffect, type RefObject } from "react";

const PAGE_FRAME_SELECTOR = "[data-page-frame]";

function clearBreakout(section: HTMLElement) {
  section.style.marginInlineStart = "";
  section.style.width = "";
}

/**
 * While `active`, stretches `sectionRef` out of the centred, capped page
 * content to the inner width of the nearest `data-page-frame` ancestor, whose
 * own padding stays as the gutter. Measured, not `100vw` (the scrollbar would
 * overflow) nor container units (a nearer container would answer instead).
 * Without a frame the section keeps to its container.
 */
export function usePageFrameBreakout(
  sectionRef: RefObject<HTMLElement | null>,
  active: boolean,
) {
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const content = section?.parentElement;
    const frame = content?.closest<HTMLElement>(PAGE_FRAME_SELECTOR);
    if (!active || !section || !content || !frame) return;

    const fitToFrame = () => {
      // Measure where the section sits on its own, then move it from there.
      clearBreakout(section);
      const frameStyle = getComputedStyle(frame);
      const paddingStart = parseFloat(frameStyle.paddingLeft) || 0;
      const paddingEnd = parseFloat(frameStyle.paddingRight) || 0;
      const innerStart =
        frame.getBoundingClientRect().left + frame.clientLeft + paddingStart;
      // clientWidth already leaves out a vertical scrollbar and the borders.
      const innerWidth = frame.clientWidth - paddingStart - paddingEnd;
      const naturalStart = section.getBoundingClientRect().left;
      section.style.marginInlineStart = `${innerStart - naturalStart}px`;
      section.style.width = `${innerWidth}px`;
    };

    fitToFrame();
    if (typeof ResizeObserver === "undefined") {
      return () => clearBreakout(section);
    }
    // The frame changes with the window and the rail; the content column can
    // move inside it without the frame changing size.
    const observer = new ResizeObserver(fitToFrame);
    observer.observe(frame);
    observer.observe(content);
    return () => {
      observer.disconnect();
      clearBreakout(section);
    };
  }, [sectionRef, active]);
}
