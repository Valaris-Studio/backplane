// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// Long enough for the sections above a target to finish their first fetch on a cold load,
// short enough that a later refetch never moves the page.
const FOLLOW_LAYOUT_FOR_MS = 5000;
const PERSON_TAKES_OVER = ["wheel", "touchmove", "keydown", "pointerdown"] as const;

// A fragment with a broken escape ("#%") names no section; decoding it would throw.
function sectionIdFrom(hash: string): string | null {
  if (hash.length < 2) return null;
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return null;
  }
}

// Focus moves to the section only if nobody has put it anywhere else: the page body, or
// the link on this page that asked for this very section.
function focusIsUnclaimed(hash: string): boolean {
  const active = document.activeElement;
  if (!active || active === document.body) return true;
  return active instanceof HTMLAnchorElement && active.hash === hash;
}

// A router navigation to "#section" (a status clause, the panel's deep link, the OAuth return to
// #integrations) changes the URL without the browser's own fragment jump. Each navigation jumps
// once: as soon as the section exists (it may arrive late, after a role check), then the page keeps
// it in view while the sections above finish loading, until that settles or the person scrolls.
export function useScrollToLocationHash() {
  const { hash, key } = useLocation();

  useEffect(() => {
    const sectionId = sectionIdFrom(hash);
    if (!sectionId) return;

    let following = true;
    let arrivalObserver: MutationObserver | null = null;
    let layoutObserver: ResizeObserver | null = null;

    function jumpTo(target: HTMLElement) {
      // jsdom implements neither scrollIntoView nor layout.
      const bringIntoView = () => target.scrollIntoView?.({ block: "start" });
      bringIntoView();
      if (focusIsUnclaimed(hash)) target.focus({ preventScroll: true });
      if (typeof ResizeObserver === "undefined") return;
      layoutObserver = new ResizeObserver(() => {
        if (following) bringIntoView();
      });
      layoutObserver.observe(target.parentElement ?? document.body);
    }

    function stopFollowing() {
      following = false;
      arrivalObserver?.disconnect();
      layoutObserver?.disconnect();
      window.clearTimeout(settleTimer);
      PERSON_TAKES_OVER.forEach((event) => window.removeEventListener(event, stopFollowing));
    }

    const target = document.getElementById(sectionId);
    if (target) {
      jumpTo(target);
    } else {
      arrivalObserver = new MutationObserver(() => {
        const arrived = document.getElementById(sectionId);
        if (!arrived) return;
        arrivalObserver?.disconnect();
        jumpTo(arrived);
      });
      arrivalObserver.observe(document.body, { childList: true, subtree: true });
    }

    const settleTimer = window.setTimeout(stopFollowing, FOLLOW_LAYOUT_FOR_MS);
    PERSON_TAKES_OVER.forEach((event) => window.addEventListener(event, stopFollowing, { passive: true }));
    return stopFollowing;
  }, [hash, key]);
}
