// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Info, Lightbulb } from "lucide-react";
import { isFocusMovedByOverlay, moveFocusAsOverlay } from "@/hooks/use-focus-trap";
import { useScrollLock } from "@/hooks/use-scroll-lock";
import { cn } from "@/lib/utils";

export type RichTooltipLink = { label: string; href: string };
export type RichTooltipRow = { label: string; value: string };
export type RichTooltipCalloutVariant = "info" | "warn" | "success" | "note";
export type RichTooltipCallout = {
  variant?: RichTooltipCalloutVariant;
  text: string;
};

// A section mirrors the panel content one level deep (no recursion) so authors
// can group related rows/callouts/code under a sub-heading without the schema
// becoming infinitely nestable.
export type RichTooltipSection = {
  title: string;
  summary?: string;
  examples?: string[];
  rows?: RichTooltipRow[];
  callouts?: RichTooltipCallout[];
  code?: string;
  links?: RichTooltipLink[];
};

export type RichTooltipPanel = {
  examples?: string[];
  rows?: RichTooltipRow[];
  callouts?: RichTooltipCallout[];
  code?: string;
  links?: RichTooltipLink[];
  sections?: RichTooltipSection[];
};

type Side = "top" | "bottom" | "left" | "right";

type RichTooltipProps = {
  summary?: string;
  panel?: RichTooltipPanel;
  // Escape hatch for callsites that need a custom layout the declarative
  // schema can't express (e.g. an interactive diagram). When supplied, it
  // renders in place of the declarative panel. `summary` still shows as the
  // popover heading so keyboard/screen-reader users aren't stranded.
  customPanel?: React.ReactNode;
  i18nKey?: string;
  children: React.ReactNode;
  side?: Side;
  avoidCollisions?: boolean;
  className?: string;
};

type TooltipContent = {
  summary: string;
  examples?: string[];
  rows?: RichTooltipRow[];
  callouts?: RichTooltipCallout[];
  code?: string;
  links?: RichTooltipLink[];
  sections?: RichTooltipSection[];
};

function asStringArray(v: unknown): string[] | undefined {
  return Array.isArray(v) && v.every((item) => typeof item === "string")
    ? (v as string[])
    : undefined;
}

function asRows(v: unknown): RichTooltipRow[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: RichTooltipRow[] = [];
  for (const item of v) {
    if (
      item && typeof item === "object"
      && typeof (item as RichTooltipRow).label === "string"
      && typeof (item as RichTooltipRow).value === "string"
    ) {
      out.push(item as RichTooltipRow);
    }
  }
  return out.length ? out : undefined;
}

function asCallouts(v: unknown): RichTooltipCallout[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: RichTooltipCallout[] = [];
  for (const item of v) {
    if (item && typeof item === "object" && typeof (item as RichTooltipCallout).text === "string") {
      out.push(item as RichTooltipCallout);
    }
  }
  return out.length ? out : undefined;
}

function asLinks(v: unknown): RichTooltipLink[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: RichTooltipLink[] = [];
  for (const item of v) {
    if (
      item && typeof item === "object"
      && typeof (item as RichTooltipLink).href === "string"
      && typeof (item as RichTooltipLink).label === "string"
    ) {
      out.push(item as RichTooltipLink);
    }
  }
  return out.length ? out : undefined;
}

function asSections(v: unknown): RichTooltipSection[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: RichTooltipSection[] = [];
  for (const item of v) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Partial<RichTooltipSection>;
    if (typeof obj.title !== "string") continue;
    out.push({
      title: obj.title,
      summary: typeof obj.summary === "string" ? obj.summary : undefined,
      examples: asStringArray(obj.examples),
      rows: asRows(obj.rows),
      callouts: asCallouts(obj.callouts),
      code: typeof obj.code === "string" ? obj.code : undefined,
      links: asLinks(obj.links),
    });
  }
  return out.length ? out : undefined;
}

const EMPTY_CONTENT: TooltipContent = { summary: "" };

// `t(..., {returnObjects:true})` plus the full asRows/asLinks/asCallouts/
// asSections revalidation costs ~16x a plain lookup, and cards mount 1-3
// tooltips each — so it must not run per render. Content is static per
// language: no callsite passes interpolation params through this hook (the one
// tooltip that interpolates, kanban.runnerBadge.touched, passes an explicit
// `summary` prop that overrides this result), so a process-wide cache keyed by
// language is safe. Misses are NOT cached: i18next may still be loading
// resources, and pinning the fallback would strand the tooltip empty.
const contentCache = new Map<string, TooltipContent>();

/**
 * Reads tooltip content from `ui.tooltips.<key>` via react-i18next.
 * Returns an empty-summary fallback when the key is missing so callers can
 * still render a safe trigger without guarding every access.
 */
export function useTooltipContent(i18nKey?: string): TooltipContent {
  const { t, i18n } = useTranslation();
  const language = i18n.language;

  return React.useMemo(() => {
    if (!i18nKey) return EMPTY_CONTENT;

    const cacheKey = `${language}:${i18nKey}`;
    const cached = contentCache.get(cacheKey);
    if (cached) return cached;

    const fullKey = `ui.tooltips.${i18nKey}`;
    const raw = t(fullKey, { returnObjects: true }) as unknown;
    if (typeof raw === "string" || raw == null) {
      const content: TooltipContent = {
        summary: typeof raw === "string" ? raw : "",
      };
      if (i18n.exists(fullKey)) contentCache.set(cacheKey, content);
      return content;
    }
    const obj = raw as Record<string, unknown>;
    const content: TooltipContent = {
      summary: typeof obj.summary === "string" ? obj.summary : "",
      examples: asStringArray(obj.examples),
      rows: asRows(obj.rows),
      callouts: asCallouts(obj.callouts),
      code: typeof obj.code === "string" ? obj.code : undefined,
      links: asLinks(obj.links),
      sections: asSections(obj.sections),
    };
    contentCache.set(cacheKey, content);
    return content;
  }, [i18nKey, language, t, i18n]);
}

// Translate classes match the chosen side: the popover's anchor point is
// positioned at the trigger edge via `top/left` style, then the popover is
// shifted so it sits on the correct side of the trigger. E.g., `side="top"`
// sets top/left to the trigger's top-center; translating -100%/-50% + a
// small gap places the popover above the trigger and horizontally centered.
const SIDE_TRANSFORMS: Record<Side, string> = {
  top: "-translate-x-1/2 -translate-y-full -mt-2",
  bottom: "-translate-x-1/2 mt-2",
  left: "-translate-x-full -translate-y-1/2 -ml-2",
  right: "-translate-y-1/2 ml-2",
};

type FixedPosition = { top: number; left: number };

// Anchor point on the trigger for each side. Popover is then translated
// relative to this anchor via SIDE_TRANSFORMS.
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

function isExternalHref(href: string): boolean {
  return /^https?:\/\//i.test(href);
}

// Workspace-relative hrefs authored in i18n (no leading slash, not a full URL)
// are resolved against the active workspace slug so tooltip links don't
// accidentally stack onto the current route. Absolute paths and external URLs
// pass through.
function resolveHref(href: string, slug: string | undefined): string {
  if (isExternalHref(href)) return href;
  if (href.startsWith("/")) return href;
  if (!slug) return `/${href}`;
  return `/${slug}/${href}`;
}

const REACHABLE_TIP_GRACE_MS = 150;

// Disabled controls are not focusable, so a tip around one falls back to the
// plain trigger, which keeps the help reachable.
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex^="-"])',
].join(",");

// The child is the trigger when the element it renders is focusable, or when
// that element only wraps one control and says nothing beside it (an icon
// button in a span). A badge holding its own remove button is not that: the
// help is about the badge, so the badge keeps a plain trigger of its own.
function focusableChildTrigger(wrapper: HTMLElement | null): HTMLElement | null {
  const root = wrapper?.firstElementChild;
  if (!(root instanceof HTMLElement)) return null;
  if (root.matches(FOCUSABLE)) return root;
  const [onlyControl, ...others] = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (!onlyControl || others.length > 0) return null;
  return onlyControl.textContent?.trim() === wrapper?.textContent?.trim() ? onlyControl : null;
}

function panelHasContent(panel: RichTooltipPanel | undefined, customPanel: React.ReactNode | undefined): boolean {
  if (customPanel) return true;
  if (!panel) return false;
  return Boolean(
    panel.examples?.length
    || panel.rows?.length
    || panel.callouts?.length
    || panel.code
    || panel.links?.length
    || panel.sections?.length,
  );
}

// Three cases (ruling 29.2, corrected):
// 1. Around a focusable child (a button, a link, a tab, a field) that child is
//    the trigger: hover and focus open the tip, the description goes on the
//    child, the child keeps its own click and keys, and a detail panel reads
//    inside the tip as text only (a link never lives in a tip).
// 2. Around plain content with a text tip, the wrapper itself is the one
//    focusable element, with no role. Content that holds a control of its own
//    (a badge's remove button) is always this case: a button is never wrapped
//    around a control, so its detail panel reads inside the tip as text.
// 3. Around plain content whose activation opens the detail panel, the wrapper
//    is a control and says so: role="button", aria-expanded and
//    aria-haspopup="dialog", named by its own text. A span, not a native
//    button, which inside a <label> would capture the label.
// Escape closes the open tip or panel first and spends the keypress (WCAG 1.4.13).
export function RichTooltip({
  summary,
  panel,
  customPanel,
  i18nKey,
  children,
  side = "top",
  avoidCollisions = false,
  className,
}: RichTooltipProps) {
  const fromI18n = useTooltipContent(i18nKey);
  const { t } = useTranslation();
  const resolvedSummary = summary ?? fromI18n.summary;
  const resolvedPanel: RichTooltipPanel | undefined = panel ?? (
    fromI18n.examples || fromI18n.links || fromI18n.rows || fromI18n.callouts
      || fromI18n.code || fromI18n.sections
      ? {
          examples: fromI18n.examples,
          rows: fromI18n.rows,
          callouts: fromI18n.callouts,
          code: fromI18n.code,
          links: fromI18n.links,
          sections: fromI18n.sections,
        }
      : undefined
  );
  const hasPanel = panelHasContent(resolvedPanel, customPanel);

  const popupId = React.useId();
  const wrapperRef = React.useRef<HTMLSpanElement | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);
  const tooltipRef = React.useRef<HTMLDivElement | null>(null);
  const { slug } = useParams<{ slug: string }>();

  const [childTrigger, setChildTrigger] = React.useState<HTMLElement | null>(null);
  const [plainHoldsControl, setPlainHoldsControl] = React.useState(false);
  const [triggerResolved, setTriggerResolved] = React.useState(false);
  const [hoverOpen, setHoverOpen] = React.useState(false);
  const [expandedOpen, setExpandedOpen] = React.useState(false);
  const [position, setPosition] = React.useState<FixedPosition>({ top: 0, left: 0 });

  // Which kind of trigger this is can only be read from the rendered children,
  // so it is resolved after each commit, before paint. The wrapper element
  // never changes, so the children never remount; until resolved it is not
  // focusable, so a control is never wrapped in another stop, even for a frame.
  // Deliberately unkeyed (children can change what they render), and settled:
  // both setters bail out when the value is unchanged.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useLayoutEffect(() => {
    const found = focusableChildTrigger(wrapperRef.current);
    setChildTrigger((current) => (current === found ? current : found));
    setPlainHoldsControl(!found && Boolean(wrapperRef.current?.querySelector(FOCUSABLE)));
    setTriggerResolved(true);
  });
  const isPlainTrigger = triggerResolved && !childTrigger;
  // Case 3: plain content, nothing interactive inside, and a panel to open.
  const opensPanel = isPlainTrigger && hasPanel && !plainHoldsControl;
  // Cases 1 and 2 with a panel: its text reads inside the tip.
  const panelInTip = hasPanel && triggerResolved && !opensPanel;

  const showTooltip = hoverOpen && !expandedOpen && Boolean(resolvedSummary);

  // Anchor the small hover tooltip to the trigger. The expanded modal centers
  // itself via CSS flex and does not need an anchor position.
  React.useLayoutEffect(() => {
    if (!showTooltip) return;
    const updatePosition = () => {
      const rect = (childTrigger ?? wrapperRef.current)?.getBoundingClientRect();
      if (!rect) return;
      const next = anchorFor(rect, side);
      const tooltip = tooltipRef.current;
      if (avoidCollisions && tooltip) {
        // Preserve the chosen side's CSS transform, then shift only the
        // viewport overflow. This matches TooltipContent's collision behavior.
        const bounds = tooltip.getBoundingClientRect();
        const left = next.left + bounds.left - (Number.parseFloat(tooltip.style.left) || 0);
        const top = next.top + bounds.top - (Number.parseFloat(tooltip.style.top) || 0);
        next.left += Math.max(8, Math.min(left, window.innerWidth - bounds.width - 8)) - left;
        next.top += Math.max(8, Math.min(top, window.innerHeight - bounds.height - 8)) - top;
      }
      setPosition((previous) => previous.top === next.top && previous.left === next.left ? previous : next);
    };
    updatePosition();
    if (!avoidCollisions) return;
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updatePosition);
    if (tooltipRef.current) observer?.observe(tooltipRef.current);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
      observer?.disconnect();
    };
  }, [showTooltip, side, avoidCollisions, childTrigger]);

  // The child describes itself by the tip only while the tip exists.
  React.useLayoutEffect(() => {
    if (!childTrigger || !showTooltip) return;
    const ownDescription = childTrigger.getAttribute("aria-describedby");
    childTrigger.setAttribute("aria-describedby", ownDescription ? `${ownDescription} ${popupId}` : popupId);
    return () => {
      if (ownDescription) childTrigger.setAttribute("aria-describedby", ownDescription);
      else childTrigger.removeAttribute("aria-describedby");
    };
  }, [childTrigger, showTooltip, popupId]);

  // Escape dismisses an open tip, and that press is spent on the tip alone, so
  // it does not also close the dialog or menu the trigger sits in. Captured at
  // the document, ahead of every bubbling listener.
  React.useEffect(() => {
    if (!showTooltip) return;
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
      event.stopPropagation();
      setHoverOpen(false);
    }
    document.addEventListener("keydown", dismissOnEscape, true);
    return () => document.removeEventListener("keydown", dismissOnEscape, true);
  }, [showTooltip]);

  useScrollLock(expandedOpen);

  React.useEffect(() => {
    if (!expandedOpen) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.isComposing && event.keyCode !== 229) {
        event.stopPropagation();
        setExpandedOpen(false);
        moveFocusAsOverlay(wrapperRef.current);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [expandedOpen]);

  React.useEffect(() => {
    if (!expandedOpen) return;
    function handlePointer(event: MouseEvent | TouchEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (wrapperRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setExpandedOpen(false);
    }
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("touchstart", handlePointer);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("touchstart", handlePointer);
    };
  }, [expandedOpen]);

  // True for a short window after any pointer press inside the trigger — the
  // signal that a following focus event is click-driven, not keyboard Tab.
  const pointerInteractionRef = React.useRef(false);
  function markPointerInteraction() {
    pointerInteractionRef.current = true;
    window.setTimeout(() => {
      pointerInteractionRef.current = false;
    }, 200);
  }

  // A tip that carries a detail panel's text is long enough to be read with the
  // pointer on it, so the pointer gets a moment to cross onto it (WCAG 1.4.13,
  // hoverable).
  const closeTimerRef = React.useRef<number | undefined>(undefined);
  function cancelPendingClose() {
    window.clearTimeout(closeTimerRef.current);
  }
  function closeOnPointerLeave() {
    cancelPendingClose();
    if (!panelInTip) {
      setHoverOpen(false);
      return;
    }
    closeTimerRef.current = window.setTimeout(() => setHoverOpen(false), REACHABLE_TIP_GRACE_MS);
  }
  React.useEffect(() => cancelPendingClose, []);

  function handleFocus() {
    // Click-driven focus on a child control must not pop the tip (the click
    // likely opened a dialog the tip would fight), but keyboard focus must show
    // it, or keyboard users lose the help mouse users get on hover.
    if (childTrigger && pointerInteractionRef.current) return;
    // Nor focus an overlay placed here by itself (see isFocusMovedByOverlay).
    if (isFocusMovedByOverlay()) return;
    setHoverOpen(true);
  }

  function togglePanel() {
    setExpandedOpen((previous) => !previous);
    setHoverOpen(false);
  }

  function handleClick() {
    // A child control's click likely opened something: the tip never lingers over it.
    if (childTrigger) {
      setHoverOpen(false);
      return;
    }
    if (opensPanel) togglePanel();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLSpanElement>) {
    if (!opensPanel || event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    togglePanel();
  }

  const canPortal = typeof document !== "undefined";
  const popoverStyle = {
    position: "fixed" as const, top: position.top, left: position.left,
    ...(avoidCollisions ? { maxWidth: "min(20rem, calc(100vw - 16px))", maxHeight: "calc(100vh - 16px)", overflow: "auto" } : {}),
  };

  const tooltipNode = showTooltip && canPortal ? (
    <div
      id={popupId}
      ref={tooltipRef}
      role="tooltip"
      style={popoverStyle}
      onMouseEnter={panelInTip ? cancelPendingClose : undefined}
      onMouseLeave={panelInTip ? closeOnPointerLeave : undefined}
      className={cn(
        "z-[60] w-max overflow-hidden rounded-[var(--radius-cap)] border border-border bg-popover px-2.5 py-1.5 text-small font-medium text-popover-foreground shadow-float",
        panelInTip ? "max-w-sm" : "max-w-xs",
        SIDE_TRANSFORMS[side],
      )}
    >
      <div>{resolvedSummary}</div>
      {/* No panel opens from here, so its text reads inside the tip; links stay on the page. */}
      {panelInTip ? (
        customPanel ? (
          <div className="mt-2 font-normal">{customPanel}</div>
        ) : resolvedPanel ? (
          <div className="font-normal">
            <PanelBody panel={resolvedPanel} slug={slug} withLinks={false} />
          </div>
        ) : null
      ) : opensPanel ? (
        <div className="mt-1 text-fine font-normal text-muted-foreground">
          {t("ui.tooltips.clickForDetails")}
        </div>
      ) : null}
    </div>
  ) : null;

  // Expanded view is a centered modal, not an anchored popover. Rich-content
  // panels were too big to fit inside a tooltip cone; centering avoids
  // viewport-edge clipping entirely and lets the user read without the
  // surrounding UI fighting for attention. The veil dims (never blurs) to
  // make the focus shift obvious.
  const popoverNode = opensPanel && expandedOpen && canPortal ? (
    <div
      data-testid="rt-backdrop"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[color:var(--veil)] p-4"
    >
      <div
        ref={popoverRef}
        role="dialog"
        aria-modal="true"
        aria-label={resolvedSummary || undefined}
        className={cn(
          "w-full max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto rounded-[var(--radius-cap)] border border-border bg-popover p-5 text-body text-popover-foreground shadow-float",
        )}
      >
        {resolvedSummary ? (
          <h3 className="font-display text-section font-semibold tracking-[-0.005em]">
            {resolvedSummary}
          </h3>
        ) : null}

        {customPanel ? (
          <div className="mt-3">{customPanel}</div>
        ) : resolvedPanel ? (
          <PanelBody panel={resolvedPanel} slug={slug} />
        ) : null}
      </div>
    </div>
  ) : null;

  return (
    <div className={cn("relative inline-flex", className)}>
      <span
        ref={wrapperRef}
        tabIndex={isPlainTrigger ? 0 : undefined}
        role={opensPanel ? "button" : undefined}
        aria-expanded={opensPanel ? expandedOpen : undefined}
        aria-haspopup={opensPanel ? "dialog" : undefined}
        aria-describedby={isPlainTrigger && showTooltip ? popupId : undefined}
        className={cn(
          "inline-flex",
          isPlainTrigger
            && "cursor-default items-center justify-center rounded-[var(--radius-sm)] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        onPointerDownCapture={markPointerInteraction}
        onMouseDownCapture={markPointerInteraction}
        onMouseEnter={() => {
          cancelPendingClose();
          setHoverOpen(true);
        }}
        onMouseLeave={closeOnPointerLeave}
        onFocus={handleFocus}
        onBlur={() => setHoverOpen(false)}
      >
        {children}
      </span>

      {tooltipNode ? createPortal(tooltipNode, document.body) : null}
      {popoverNode ? createPortal(popoverNode, document.body) : null}
    </div>
  );
}

function PanelBody({
  panel,
  slug,
  withLinks = true,
}: {
  panel: RichTooltipPanel;
  slug: string | undefined;
  withLinks?: boolean;
}) {
  return (
    <div className="mt-3 flex flex-col gap-3">
      {panel.rows?.length ? <RowsBlock rows={panel.rows} /> : null}
      {panel.callouts?.length ? <CalloutsBlock callouts={panel.callouts} /> : null}
      {panel.code ? <CodeBlock code={panel.code} /> : null}
      {panel.examples?.length ? <ExamplesBlock examples={panel.examples} /> : null}
      {panel.sections?.length ? <SectionsBlock sections={panel.sections} slug={slug} withLinks={withLinks} /> : null}
      {withLinks && panel.links?.length ? <LinksBlock links={panel.links} slug={slug} /> : null}
    </div>
  );
}

function ExamplesBlock({ examples }: { examples: string[] }) {
  return (
    <ul
      data-testid="rt-examples"
      className="flex flex-col gap-1.5 text-small text-muted-foreground"
    >
      {examples.map((example, index) => (
        <li
          key={`${index}-${example}`}
          className="pl-3 -indent-3 before:content-['·'] before:pr-2 before:text-muted-foreground"
        >
          {example}
        </li>
      ))}
    </ul>
  );
}

function RowsBlock({ rows }: { rows: RichTooltipRow[] }) {
  return (
    <table
      data-testid="rt-rows"
      className="w-full border-collapse text-small"
    >
      <tbody>
        {rows.map((row, index) => (
          <tr
            key={`${index}-${row.label}`}
            className="border-b border-border last:border-b-0"
          >
            <th
              scope="row"
              className="py-1 pr-3 text-left align-top font-medium text-muted-foreground"
            >
              {row.label}
            </th>
            <td className="py-1 align-top font-data text-figure text-foreground">
              {row.value}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Tone is carried by the glyph, the ink and a soft fill; never by a side stripe.
const CALLOUT_STYLES: Record<RichTooltipCalloutVariant, { tint: string; icon: React.ComponentType<{ className?: string }> }> = {
  info: {
    tint: "bg-info/10 text-[color:var(--color-info-foreground)]",
    icon: Info,
  },
  warn: {
    tint: "bg-warning/12 text-[color:var(--color-warning-foreground)]",
    icon: AlertTriangle,
  },
  success: {
    tint: "bg-success/12 text-[color:var(--color-success-foreground)]",
    icon: CheckCircle2,
  },
  note: {
    tint: "bg-surface-2 text-foreground",
    icon: Lightbulb,
  },
};

function CalloutsBlock({ callouts }: { callouts: RichTooltipCallout[] }) {
  return (
    <ul data-testid="rt-callouts" className="flex flex-col gap-1.5">
      {callouts.map((callout, index) => {
        const variant = callout.variant ?? "note";
        const { tint, icon: Icon } = CALLOUT_STYLES[variant];
        return (
          <li
            key={`${index}-${callout.text}`}
            data-variant={variant}
            className={cn(
              "flex items-start gap-2 rounded-[var(--radius-sm)] px-2 py-1.5 text-small",
              tint,
            )}
          >
            <Icon className="mt-[2px] size-[14px] shrink-0" aria-hidden />
            <span>{callout.text}</span>
          </li>
        );
      })}
    </ul>
  );
}

function CodeBlock({ code }: { code: string }) {
  return (
    <pre
      data-testid="rt-code"
      className="overflow-x-auto rounded-[var(--radius-sm)] bg-muted p-2 text-fine"
    >
      <code className="font-mono">{code}</code>
    </pre>
  );
}

function LinksBlock({ links, slug }: { links: RichTooltipLink[]; slug: string | undefined }) {
  return (
    <div
      data-testid="rt-links"
      className="flex flex-wrap gap-x-3 gap-y-1 text-small font-medium"
    >
      {links.map((link) => {
        const external = isExternalHref(link.href);
        const href = resolveHref(link.href, slug);
        return (
          <a
            key={link.href}
            href={href}
            className="rounded-[var(--radius-sm)] text-foreground underline decoration-control underline-offset-4 hover:decoration-current focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {link.label}
          </a>
        );
      })}
    </div>
  );
}

function SectionsBlock({
  sections,
  slug,
  withLinks,
}: {
  sections: RichTooltipSection[];
  slug: string | undefined;
  withLinks: boolean;
}) {
  return (
    <div data-testid="rt-sections" className="flex flex-col gap-3">
      {sections.map((section, index) => (
        <section
          key={`${index}-${section.title}`}
          className="border-t border-border pt-3 first:border-t-0 first:pt-0"
        >
          <h4 className="text-body font-semibold text-foreground">
            {section.title}
          </h4>
          {section.summary ? (
            <p className="mt-1 text-small text-foreground">{section.summary}</p>
          ) : null}
          <div className="mt-2 flex flex-col gap-2">
            {section.rows?.length ? <RowsBlock rows={section.rows} /> : null}
            {section.callouts?.length ? <CalloutsBlock callouts={section.callouts} /> : null}
            {section.code ? <CodeBlock code={section.code} /> : null}
            {section.examples?.length ? <ExamplesBlock examples={section.examples} /> : null}
            {withLinks && section.links?.length ? <LinksBlock links={section.links} slug={slug} /> : null}
          </div>
        </section>
      ))}
    </div>
  );
}
