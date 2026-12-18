// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { QUICK_FILTER_ORDER, quickFiltersThatFit } from "../components/BoardFilterBar";

// The tab row's gap between the tabs and the filters, and the gap between chips.
const TABS_TO_FILTERS_GAP_PX = 12;
const CHIP_GAP_PX = 6;
// The chip group's own padding (2px each side), which keeps a pressed chip's ring visible.
const CHIP_GROUP_PADDING_PX = 4;

/**
 * How many quick filters fit beside the tabs, measured from an invisible row
 * of every chip (`measureRef`, see QuickFilterMeasure). Re-measured on every
 * render, since counts and language change chip widths, and on resize.
 */
export function useQuickFilterFit(enabled: boolean) {
  const rowRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [inlineCount, setInlineCount] = useState(QUICK_FILTER_ORDER.length);

  const measure = useCallback(() => {
    const row = rowRef.current;
    const tabs = tabsRef.current?.querySelector<HTMLElement>("[data-tab-scroller]");
    const measurer = measureRef.current;
    if (!row || !tabs || !measurer) return;
    const widths = Array.from(measurer.children, (child) => child.getBoundingClientRect().width);
    const moreWidth = widths.pop() ?? 0;
    const rowWidth = row.clientWidth;
    const next = quickFiltersThatFit({
      room: rowWidth - tabs.scrollWidth - TABS_TO_FILTERS_GAP_PX - CHIP_GROUP_PADDING_PX,
      chipWidths: widths,
      moreWidth,
      gap: CHIP_GAP_PX,
      measured: rowWidth > 0,
    });
    setInlineCount((current) => (current === next ? current : next));
  }, []);

  useLayoutEffect(() => {
    if (enabled) measure();
  });

  useLayoutEffect(() => {
    if (!enabled || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measure());
    if (rowRef.current) observer.observe(rowRef.current);
    if (measureRef.current) observer.observe(measureRef.current);
    return () => observer.disconnect();
  }, [enabled, measure]);

  return { rowRef, tabsRef, measureRef, inlineCount: enabled ? inlineCount : 0 };
}
