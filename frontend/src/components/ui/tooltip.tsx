// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { createPortal } from "react-dom";
import { isFocusMovedByOverlay } from "@/hooks/use-focus-trap";
import { cn } from "@/lib/utils";

type Side = "top" | "bottom" | "left" | "right";
type FixedPosition = { top: number; left: number };
const VIEWPORT_GUTTER = 8;

// The popover is rendered at the trigger anchor point and then translated into
// place via SIDE_TRANSFORMS (mirrors rich-tooltip.tsx).
const SIDE_TRANSFORMS: Record<Side, string> = {
  top: "-translate-x-1/2 -translate-y-full -mt-2",
  bottom: "-translate-x-1/2 mt-2",
  left: "-translate-x-full -translate-y-1/2 -ml-2",
  right: "-translate-y-1/2 ml-2",
};

function anchorFor(rect: DOMRect, side: Side): FixedPosition {
  switch (side) {
    case "top":
      return { top: rect.top, left: rect.left + rect.width / 2 };
    case "bottom":
      return { top: rect.bottom, left: rect.left + rect.width / 2 };
    case "left":
      return { top: rect.top + rect.height / 2, left: rect.left };
    case "right":
      return { top: rect.top + rect.height / 2, left: rect.right };
  }
}

type TooltipContextValue = {
  open: boolean;
  // Trigger anchor for positioning. Set by TooltipTrigger when present;
  // otherwise falls back to the wrapper span so consumers that drop the element
  // directly inside <Tooltip> (no TooltipTrigger) still anchor correctly.
  triggerRef: React.RefObject<HTMLElement | null>;
  hasTrigger: React.MutableRefObject<boolean>;
};

const TooltipContext = React.createContext<TooltipContextValue | null>(null);

function TooltipProvider({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

// One tip on screen at a time: opening one closes whichever was open, so a
// focused item's tip and a hovered item's tip never stack.
let closeOpenTooltip: (() => void) | null = null;

function Tooltip({ children }: { children: React.ReactNode }) {
  const [open, setOpenState] = React.useState(false);
  const triggerRef = React.useRef<HTMLElement | null>(null);
  const hasTrigger = React.useRef(false);

  const close = React.useCallback(() => setOpenState(false), []);
  const setOpen = React.useCallback(
    (next: boolean) => {
      if (next) {
        if (closeOpenTooltip && closeOpenTooltip !== close) closeOpenTooltip();
        closeOpenTooltip = close;
      } else if (closeOpenTooltip === close) {
        closeOpenTooltip = null;
      }
      setOpenState(next);
    },
    [close],
  );

  React.useEffect(() => () => {
    if (closeOpenTooltip === close) closeOpenTooltip = null;
  }, [close]);

  // Escape dismisses an open tip (WCAG 1.4.13) and is spent on the tip alone.
  React.useEffect(() => {
    if (!open) return;
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      event.stopPropagation();
      setOpen(false);
    }
    document.addEventListener("keydown", dismissOnEscape, true);
    return () => document.removeEventListener("keydown", dismissOnEscape, true);
  }, [open, setOpen]);

  // A stable ref: an inline callback is detached and re-attached on every
  // render, and the render that opens the tip is exactly when the content
  // reads the anchor, which then measured as an empty rect at the corner.
  const anchorRef = React.useCallback((node: HTMLSpanElement | null) => {
    if (!hasTrigger.current) triggerRef.current = node;
  }, []);

  return (
    <TooltipContext.Provider value={{ open, triggerRef, hasTrigger }}>
      {/* The wrapper hosts the hover/focus listeners AND serves as the default
          position anchor when no explicit TooltipTrigger is used. The CONTENT
          is portaled to <body> (see TooltipContent) so it escapes any
          overflow-hidden / clipping ancestor — z-index alone cannot. */}
      <span
        ref={anchorRef}
        data-tooltip-root=""
        className="relative inline-flex"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          // Focus an overlay moved here by itself is not a request for help.
          if (!isFocusMovedByOverlay()) setOpen(true);
        }}
        onBlur={() => setOpen(false)}
      >
        {children}
      </span>
    </TooltipContext.Provider>
  );
}

function TooltipTrigger({
  children,
  asChild,
}: {
  children: React.ReactNode;
  asChild?: boolean;
}) {
  const ctx = React.useContext(TooltipContext);
  // Stable for the same reason as the wrapper's anchor ref above: it depends
  // only on the context's refs, never on the open flag that changes with them.
  const triggerRef = ctx?.triggerRef;
  const hasTrigger = ctx?.hasTrigger;
  const setRef = React.useCallback(
    (node: HTMLElement | null) => {
      if (!triggerRef || !hasTrigger) return;
      // An explicit TooltipTrigger takes precedence over the wrapper-span fallback.
      if (node) hasTrigger.current = true;
      triggerRef.current = node;
    },
    [triggerRef, hasTrigger],
  );

  // When asChild, clone the single child and attach the ref so we can measure
  // its rect. Otherwise wrap in a span we can ref.
  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{ ref?: React.Ref<HTMLElement> }>;
    const childRef = (child as { ref?: React.Ref<HTMLElement> }).ref;
    return React.cloneElement(child, {
      ref: (node: HTMLElement | null) => {
        setRef(node);
        if (typeof childRef === "function") childRef(node);
        else if (childRef && typeof childRef === "object")
          (childRef as React.MutableRefObject<HTMLElement | null>).current = node;
      },
    });
  }

  return (
    <span ref={setRef} className="inline-flex">
      {children}
    </span>
  );
}

function TooltipContent({
  children,
  className,
  side = "top",
  variant = "default",
  avoidCollisions = false,
}: {
  children: React.ReactNode;
  className?: string;
  side?: Side;
  variant?: "default" | "info";
  avoidCollisions?: boolean;
}) {
  const ctx = React.useContext(TooltipContext);
  const open = ctx?.open ?? false;
  const [position, setPosition] = React.useState<FixedPosition>({ top: 0, left: 0 });
  const contentRef = React.useRef<HTMLDivElement | null>(null);

  // Re-measure the trigger every time the tooltip opens so the fixed-position
  // popover tracks the trigger's current viewport location. We render as soon
  // as `open` (not gated on a measured position) so the tooltip never gets
  // stuck closed if a rect read returns nothing (e.g. jsdom) — it just anchors
  // at 0,0 until the layout effect refines it.
  React.useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const rect = ctx?.triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const next = anchorFor(rect, side);
      const content = contentRef.current;
      if (avoidCollisions && content) {
        const bounds = content.getBoundingClientRect();
        // Measure the rendered offset so side transforms and caller margins
        // remain authoritative even when the fixed anchor needs to shift.
        const left = next.left + bounds.left - (Number.parseFloat(content.style.left) || 0);
        const top = next.top + bounds.top - (Number.parseFloat(content.style.top) || 0);
        const clampedLeft = Math.max(VIEWPORT_GUTTER, Math.min(left, window.innerWidth - bounds.width - VIEWPORT_GUTTER));
        const clampedTop = Math.max(VIEWPORT_GUTTER, Math.min(top, window.innerHeight - bounds.height - VIEWPORT_GUTTER));
        next.left += clampedLeft - left;
        next.top += clampedTop - top;
      }
      setPosition((previous) => previous.top === next.top && previous.left === next.left ? previous : next);
    };
    updatePosition();
    if (!avoidCollisions) return;
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updatePosition);
    if (contentRef.current) observer?.observe(contentRef.current);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      observer?.disconnect();
    };
  }, [open, side, ctx, avoidCollisions]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={contentRef}
      role="tooltip"
      style={{
        position: "fixed", top: position.top, left: position.left,
        ...(avoidCollisions ? {
          maxWidth: `calc(100vw - ${VIEWPORT_GUTTER * 2}px)`,
          maxHeight: `calc(100vh - ${VIEWPORT_GUTTER * 2}px)`,
          overflow: "auto",
        } : {}),
      }}
      className={cn(
        "z-[60] overflow-hidden rounded-[var(--radius-cap)] border border-border bg-popover px-2.5 py-1.5 text-small font-medium text-popover-foreground shadow-float",
        variant === "info" &&
          "w-[256px] font-normal",
        SIDE_TRANSFORMS[side],
        className,
      )}
    >
      {children}
    </div>,
    document.body,
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
