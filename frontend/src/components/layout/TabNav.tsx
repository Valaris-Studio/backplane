// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useLocation, type To } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { RichTooltip } from "@/components/ui/rich-tooltip";

interface Tab {
  label: string;
  /** Route segment under `basePath`; the tab is active while the pathname is under it. */
  path?: string;
  /** React key when `path` does not identify the tab (views in the query string). */
  key?: string;
  /** Link target; overrides `${basePath}/${path}`. */
  to?: To;
  /** Overrides the pathname match; drives aria-current and scroll-into-view. */
  active?: boolean;
  /** Rendered inside the link after the label, so a count is part of its name. */
  badge?: ReactNode;
  /** Accepted so existing callers compile; tabs are words, drawn without icons. */
  icon?: LucideIcon;
  disabled?: boolean;
  /** Secondary tabs are quieter and sit after a rule, still one click away. */
  tone?: "primary" | "secondary";
  /** Optional `ui.tooltips.<key>` lookup for a RichTooltip wrapping this tab. */
  tooltipKey?: string;
}

interface TabNavProps {
  tabs: Tab[];
  basePath: string;
  /** Wrap the tabs onto more lines instead of scrolling them sideways. */
  wrap?: boolean;
  /** Names the navigation; pass it whenever a page holds more than one TabNav. */
  label?: string;
}

const TAB_SHAPE =
  "relative -mb-px flex h-[36px] items-center gap-[6px] whitespace-nowrap border-b-2 px-2 text-[13.5px] transition-colors duration-150 pointer-coarse:h-[44px]";
// Room kept between a tab scrolled into view and the edge, so the fade never covers it.
const FADE_ROOM_PX = 28;
const NO_OVERFLOW = { start: false, end: false };

const KEY_STEPS: Record<string, (current: number, last: number) => number> = {
  ArrowRight: (current, last) => (current === last ? 0 : current + 1),
  ArrowLeft: (current, last) => (current === 0 ? last : current - 1),
  Home: () => 0,
  End: (_current, last) => last,
};

export function TabNav({ tabs, basePath, wrap = false, label }: TabNavProps) {
  const location = useLocation();
  const rowRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(NO_OVERFLOW);
  const keyOf = (tab: Tab) => tab.key ?? tab.path ?? tab.label;
  const activeTab = tabs.find(
    (tab) =>
      tab.active ?? (tab.path !== undefined && location.pathname.startsWith(`${basePath}/${tab.path}`)),
  );
  const activeKey = activeTab ? keyOf(activeTab) : undefined;

  // A scrolled row says where tabs continue: one fade per hidden edge.
  const measureOverflow = useCallback(() => {
    const row = rowRef.current;
    if (!row || wrap) {
      setOverflow(NO_OVERFLOW);
      return;
    }
    const maxScroll = row.scrollWidth - row.clientWidth;
    const next = { start: row.scrollLeft > 1, end: row.scrollLeft < maxScroll - 1 };
    setOverflow((current) => (current.start === next.start && current.end === next.end ? current : next));
  }, [wrap]);

  useLayoutEffect(() => {
    measureOverflow();
    const row = rowRef.current;
    if (!row || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureOverflow);
    observer.observe(row);
    return () => observer.disconnect();
  }, [measureOverflow, tabs]);

  // The active tab is scrolled into view on mount and whenever it changes.
  useLayoutEffect(() => {
    const row = rowRef.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (wrap || !row || !active) return;
    const rowRect = row.getBoundingClientRect();
    const tabRect = active.getBoundingClientRect();
    const tabLeft = tabRect.left - rowRect.left + row.scrollLeft;
    const tabRight = tabLeft + tabRect.width;
    if (tabLeft - FADE_ROOM_PX < row.scrollLeft) {
      row.scrollLeft = Math.max(0, tabLeft - FADE_ROOM_PX);
    } else if (tabRight + FADE_ROOM_PX > row.scrollLeft + rowRect.width) {
      row.scrollLeft = tabRight + FADE_ROOM_PX - rowRect.width;
    }
    measureOverflow();
  }, [activeKey, wrap, measureOverflow]);

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = KEY_STEPS[event.key];
    const links = Array.from(rowRef.current?.querySelectorAll<HTMLAnchorElement>("a[data-tab-link]") ?? []);
    const current = links.indexOf(document.activeElement as HTMLAnchorElement);
    if (!step || current === -1) return;
    event.preventDefault();
    links[step(current, links.length - 1)]?.focus();
  }

  return (
    <nav aria-label={label} className="relative border-b border-border">
      <div
        ref={rowRef}
        data-tab-scroller
        onScroll={measureOverflow}
        onKeyDown={handleKeyDown}
        className={cn("flex items-end", wrap ? "flex-wrap" : "no-scrollbar overflow-x-auto")}
      >
        {tabs.map((tab, index) => {
          const isActive = keyOf(tab) === activeKey;
          const isSecondary = tab.tone === "secondary";
          const startsSecondaryGroup = isSecondary && index > 0 && tabs[index - 1]?.tone !== "secondary";

          // The active tab is marked by weight plus a boundary, never by colour alone.
          const tabNode = tab.disabled ? (
            <span
              className={cn(TAB_SHAPE, "cursor-not-allowed border-transparent font-medium text-muted-foreground opacity-60")}
            >
              {tab.label}
            </span>
          ) : (
            <Link
              to={tab.to ?? `${basePath}/${tab.path}`}
              data-tab-link
              aria-current={isActive ? "page" : undefined}
              className={cn(
                TAB_SHAPE,
                "rounded-t-[var(--radius-sm)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                isActive
                  ? "border-[color:var(--color-primary)] font-bold text-foreground"
                  : cn(
                      "border-transparent font-medium hover:text-foreground",
                      isSecondary ? "text-muted-foreground" : "text-ink-2",
                    ),
              )}
            >
              {tab.label}
              {/* The space keeps the link's name "Decisiones 3", not one word; the flex gap draws the visual one. */}
              {tab.badge ? <> {tab.badge}</> : null}
            </Link>
          );

          return (
            <Fragment key={keyOf(tab)}>
              {startsSecondaryGroup ? (
                <span
                  data-tab-group-separator
                  aria-hidden="true"
                  className="mx-1.5 mb-[10px] h-[16px] w-px shrink-0 bg-control"
                />
              ) : null}
              {tab.tooltipKey ? (
                <RichTooltip i18nKey={tab.tooltipKey} side="bottom">
                  {tabNode}
                </RichTooltip>
              ) : (
                tabNode
              )}
            </Fragment>
          );
        })}
      </div>
      {overflow.start ? (
        <span
          data-tab-fade="start"
          aria-hidden="true"
          className="pointer-events-none absolute bottom-px left-0 top-0 w-[28px] bg-gradient-to-r from-background to-transparent"
        />
      ) : null}
      {overflow.end ? (
        <span
          data-tab-fade="end"
          aria-hidden="true"
          className="pointer-events-none absolute bottom-px right-0 top-0 w-[28px] bg-gradient-to-l from-background to-transparent"
        />
      ) : null}
    </nav>
  );
}
