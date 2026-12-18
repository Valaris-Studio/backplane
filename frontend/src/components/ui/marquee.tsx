// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

interface MarqueeProps {
  text: string;
  /**
   * When true the line is collapsed (grid-rows 0fr) until the nearest
   * `.group` ancestor is hovered or holds keyboard focus — the kanban-card
   * behaviour. When false the line is always shown (page/board headers).
   */
  revealOnHover?: boolean;
  className?: string;
  /** Class applied to the text itself (font size / colour). */
  textClassName?: string;
  /** Accepted for existing callers; the line no longer scrolls, so there are no edges to fade. */
  fadeFrom?: string;
}

// The name is historical: nothing scrolls. The line truncates, and when it
// overflows the full text is one hover (native title) or one keyboard focus
// away. Overflow is measured from the line itself (a truncated element reports
// scrollWidth > clientWidth), so the text exists exactly once in the DOM.
export function Marquee({
  text,
  revealOnHover = false,
  className,
  textClassName = "text-fine text-muted-foreground",
}: MarqueeProps) {
  const lineRef = useRef<HTMLParagraphElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);

  // Re-measured on container resize (rail collapse, window resize, font swap).
  useLayoutEffect(() => {
    const line = lineRef.current;
    if (!line) return;
    function measure() {
      const el = lineRef.current;
      if (!el) return;
      // +1px tolerance: sub-pixel rounding is not overflow.
      setOverflowing(el.scrollWidth > el.clientWidth + 1);
    }
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    return () => observer.disconnect();
  }, [text]);

  // Inside a card the card is the focus stop (a nested one would be a nested
  // interactive control), so the card's focus unwraps the line; standing
  // alone, an overflowing line becomes its own focus stop.
  const ownsFocusStop = overflowing && !revealOnHover;

  const body = (
    <div
      data-marquee
      tabIndex={ownsFocusStop ? 0 : undefined}
      className={cn(
        "relative min-w-0 overflow-hidden",
        ownsFocusStop &&
          "rounded-[var(--radius-sm)] focus-visible:[&>p]:whitespace-normal",
        className,
      )}
    >
      <p
        ref={lineRef}
        title={overflowing ? text : undefined}
        className={cn(
          "truncate",
          revealOnHover && "group-focus-within:whitespace-normal",
          textClassName,
        )}
      >
        {text}
      </p>
    </div>
  );

  if (!revealOnHover) return body;

  // Animating grid-template-rows 0fr → 1fr adds no height when idle and never
  // shifts sibling cards.
  return (
    <div
      data-card-marquee
      className="grid grid-rows-[0fr] transition-[grid-template-rows] duration-200 ease-out-expo group-focus-within:grid-rows-[1fr] group-hover:grid-rows-[1fr] motion-reduce:transition-none"
    >
      <div className="overflow-hidden pt-1">{body}</div>
    </div>
  );
}
