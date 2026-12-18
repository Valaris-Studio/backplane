// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";

// `:not([tabindex^="-"])` excludes programmatically-focusable-only nodes: an
// element with tabindex="-1" can receive focus via .focus() but must never be a
// Tab stop, so it does not belong in the cycle.
const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex^="-"])',
].join(",");

// Portal children are outside their parent's DOM subtree. Keep activation order
// so a parent's late enter animation cannot reclaim a newer modal's focus.
const activeTraps: HTMLElement[] = [];

export type InitialFocus = "first" | "container";

// Focus an overlay moves on its own (its first stop on open, the opener on
// close) is not the person navigating, so help tips that open on focus read
// this and stay shut: otherwise the next Escape is spent on a tip nobody asked
// for instead of closing the overlay.
let overlayFocusMoves = 0;

export function isFocusMovedByOverlay(): boolean {
  return overlayFocusMoves > 0;
}

export function moveFocusAsOverlay(target: HTMLElement | null | undefined): void {
  if (!target) return;
  overlayFocusMoves += 1;
  try {
    target.focus();
  } finally {
    overlayFocusMoves -= 1;
  }
}

// First tabbable node, else the container itself (which carries tabIndex={-1}
// precisely so a content-free overlay still owns focus). A reading surface asks
// for the container so no control lights up and its name is announced first.
function focusInto(container: HTMLElement, initialFocus: InitialFocus) {
  if (initialFocus === "container") {
    moveFocusAsOverlay(container);
    return;
  }
  moveFocusAsOverlay(focusableWithin(container)[0] ?? container);
}

function focusableWithin(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(
    (element) =>
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-hidden") !== "true" &&
      !element.closest("[inert]") &&
      isRendered(element, container),
  );
  return oneStopPerRadioGroup(candidates);
}

// Read from computed style rather than layout (offsetParent is always null in
// jsdom): visibility inherits, so the node's own value covers its ancestors;
// display does not, so the walk climbs to the container.
function isRendered(element: HTMLElement, container: HTMLElement) {
  const { visibility } = window.getComputedStyle(element);
  if (visibility === "hidden" || visibility === "collapse") return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    if (window.getComputedStyle(node).display === "none") return false;
    if (node === container) break;
  }
  return true;
}

// A radio group is one Tab stop (its checked radio, else its first); the arrow
// keys move within it.
function oneStopPerRadioGroup(candidates: HTMLElement[]) {
  const stops = new Map<HTMLFormElement | null, Map<string, HTMLInputElement>>();
  const groupedRadio = (element: HTMLElement) =>
    element instanceof HTMLInputElement && element.type === "radio" && element.name !== ""
      ? element
      : null;

  for (const element of candidates) {
    const radio = groupedRadio(element);
    if (!radio) continue;
    const byName = stops.get(radio.form) ?? new Map<string, HTMLInputElement>();
    stops.set(radio.form, byName);
    const current = byName.get(radio.name);
    if (!current || (radio.checked && !current.checked)) byName.set(radio.name, radio);
  }

  return candidates.filter((element) => {
    const radio = groupedRadio(element);
    return !radio || stops.get(radio.form)?.get(radio.name) === radio;
  });
}

// keyCode 229 is the composition key some browsers report instead of setting
// isComposing; either way the Escape belongs to the input method.
function isComposing(event: KeyboardEvent) {
  return event.isComposing || event.keyCode === 229;
}

/**
 * Confines Tab focus to `containerRef` while `active`, moves focus inside on
 * activation, and returns it to the previously-focused element on teardown.
 *
 * The cycle holds only stops a person can reach: not disabled or aria-hidden,
 * not inside an `inert` subtree, not hidden by `display` or `visibility`, and
 * one stop per radio group. An Escape that ends a text composition never
 * dismisses.
 *
 * `deferInitialFocus` hands the WHEN of initial focus to the caller, which
 * matters for animated overlays: a browser silently refuses `.focus()` inside a
 * `visibility: hidden` subtree (the overlay's `autoAlpha` tween), and focusing
 * mid-tween scrolls jarringly. Deferred callers arm focus from their enter
 * animation's completion via
 * the returned callback. Tab trapping and focus restoration are unaffected —
 * they arm with the trap, not with initial focus.
 */
export function useFocusTrap(
  containerRef: React.RefObject<HTMLElement | null>,
  active: boolean,
  {
    deferInitialFocus = false,
    initialFocus = "first",
    onEscape,
  }: { deferInitialFocus?: boolean; initialFocus?: InitialFocus; onEscape?: () => void } = {},
): () => void {
  const previouslyFocused = React.useRef<HTMLElement | null>(null);
  // The opener is read during the render that activates the trap, before the
  // content commits: a field inside with autoFocus takes focus in that same
  // commit, ahead of every effect, and would be mistaken for the opener.
  const openerAtActivation = React.useRef<HTMLElement | null>(null);
  const wasActive = React.useRef(false);
  if (active && !wasActive.current) {
    openerAtActivation.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  }
  wasActive.current = active;
  const escapeHandler = React.useRef(onEscape);
  escapeHandler.current = onEscape;
  // Read at focus time by both the immediate and the deferred path, without re-arming the trap.
  const initialFocusTarget = React.useRef(initialFocus);
  initialFocusTarget.current = initialFocus;
  // Deferred initial focus is a rendezvous between two independent effects: the
  // caller's animation effect (which arms) and the trap effect below (which
  // resolves the container, possibly a commit later). Either can win the race —
  // under reduced motion the caller arms synchronously, before the container is
  // even promoted — so both sides record their half here and whichever arrives
  // second performs the focus.
  const pendingArm = React.useRef(false);
  const armableContainer = React.useRef<HTMLElement | null>(null);
  // The container can mount inside a portal on a later commit than the one that
  // flips `active`, leaving `containerRef.current` null when an `[active]`-keyed
  // effect first runs. Nothing notifies on ref attachment, so this effect is
  // deliberately unkeyed: it re-reads the ref after every commit and promotes
  // the node to state the render it finally exists. Once ref and state agree it
  // skips the dispatch entirely — this runs after EVERY commit, and hosts keep
  // inactive traps mounted at scale (one per KanbanCard), so a settled trap
  // must schedule nothing. The functional equality guard stays as a backstop.
  const [container, setContainer] = React.useState<HTMLElement | null>(null);

  // The [active, containerRef] array this rule suggests is the bug it looks
  // like a fix for: both deps are stable across the commit that attaches the
  // ref, so the effect never re-runs and the trap never arms.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    const resolved = active ? containerRef.current : null;
    if (resolved === container) return;
    setContainer((current) => (current === resolved ? current : resolved));
  });

  React.useEffect(() => {
    if (!active || !container) return;
    // Local binding: narrows away the null for the closure below, which TS
    // cannot do for a captured state variable.
    const trapped = container;
    activeTraps.push(trapped);

    const opener = openerAtActivation.current;
    previouslyFocused.current =
      opener && opener !== document.body && !trapped.contains(opener)
        ? opener
        : document.activeElement instanceof HTMLElement && !trapped.contains(document.activeElement)
          ? document.activeElement
          : null;

    if (!deferInitialFocus) {
      focusInto(trapped, initialFocusTarget.current);
    } else if (pendingArm.current) {
      pendingArm.current = false;
      focusInto(trapped, initialFocusTarget.current);
    } else {
      armableContainer.current = trapped;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (activeTraps.at(-1) !== trapped) return;
      if (event.key === "Escape" && isComposing(event)) return;
      // Portaled consent dialogs share the sheet's document. Only the active
      // focus trap may dismiss, otherwise one Escape also closes its parent.
      if (event.key === "Escape" && !event.defaultPrevented && escapeHandler.current) {
        event.preventDefault();
        event.stopPropagation();
        escapeHandler.current();
        return;
      }
      // A Tab something inside already handled (a menu handing focus back to
      // its trigger) must not be wrapped on top of that move.
      if (event.key !== "Tab" || event.defaultPrevented) return;

      const focusable = focusableWithin(trapped);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        // Nothing to cycle between: keep focus pinned on the container rather
        // than letting Tab walk out into the page behind the modal.
        event.preventDefault();
        trapped.focus();
        return;
      }

      const current = document.activeElement;

      // The container itself is not in the cycle (tabIndex -1): from it, Shift+Tab
      // would otherwise walk to whatever precedes the container in the page.
      if (!trapped.contains(current) || current === trapped) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }

      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      activeTraps.splice(activeTraps.lastIndexOf(trapped), 1);
      armableContainer.current = null;
      pendingArm.current = false;
      moveFocusAsOverlay(previouslyFocused.current);
    };
  }, [active, container, deferInitialFocus]);

  const activeRef = React.useRef(active);
  activeRef.current = active;

  return React.useCallback(() => {
    // An arm while closed is meaningless and must not carry over: it would
    // pre-arm the NEXT open and focus the content during its hidden window —
    // the exact bug this deferral exists to prevent.
    if (!activeRef.current) return;

    // The enter tween completes ~250ms after open; a fast user (or a test
    // driver) can already be typing inside the content by then. Initial focus
    // is a courtesy, not a claim — never pull focus off wherever it has
    // legitimately landed within the trap.
    const trappedNow = armableContainer.current ?? containerRef.current;
    if (
      trappedNow?.contains(document.activeElement) ||
      (trappedNow && activeTraps.includes(trappedNow) && activeTraps.at(-1) !== trappedNow)
    ) {
      armableContainer.current = null;
      pendingArm.current = false;
      return;
    }

    const trapped = armableContainer.current;
    if (!trapped) {
      // The trap has not resolved its container yet (it can take one extra
      // commit). Leave the request standing so it fires the moment the trap
      // arms; teardown clears it.
      pendingArm.current = true;
      return;
    }
    armableContainer.current = null;
    focusInto(trapped, initialFocusTarget.current);
  }, [containerRef]);
}
