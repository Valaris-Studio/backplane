// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { animate } from "motion/mini";
import { prefersReducedMotion } from "@/lib/animations";
import { PLANE_GLYPH_HEADING_DEG, PLANE_GLYPH_PATH, PLANE_GLYPH_VIEWBOX } from "./plane-glyph";

const FLIGHT_SECONDS = 0.24;
const LANDING_FADE_SECONDS = 0.12;
const EXPONENTIAL_EASE_OUT = [0.16, 1, 0.3, 1] as const;
// Removes the glyph even when the animation never reports back (a cancelled effect, a frozen tab).
const PLANE_REMOVAL_DEADLINE_MS = 1000;
const REDUCED_MOTION_HIGHLIGHT_MS = 1000;
const PLANE_SIZE_PX = 18;
// The plane perches on the target's top edge, overlapping it by this much, so it never covers the words it lands on.
const PERCH_OVERLAP_PX = 2;
const ARC_SAMPLES = 12;
// How far the arc bulges from the straight line, as a fraction of the distance flown.
const ARC_BOW = 0.22;
// Without an origin the plane takes off from below and to the left of the target, as in the comp.
const DEFAULT_TAKEOFF_OFFSET = { x: -160, y: 40 };
// Above dialogs and sheets (z-50), where a card is often moved from.
const PLANE_Z_INDEX = "70";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

interface Point {
  x: number;
  y: number;
}

export interface PlaneArrivalOptions {
  from?: DOMRect;
}

function centerOf(rect: Pick<DOMRect, "left" | "top" | "width" | "height">): Point {
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function perchOn(rect: DOMRect): Point {
  return { x: rect.left + rect.width / 2, y: rect.top - PLANE_SIZE_PX / 2 + PERCH_OVERLAP_PX };
}

function defaultTakeoff(landing: Point): Point {
  const leftTakeoffX = landing.x + DEFAULT_TAKEOFF_OFFSET.x;
  return {
    x: leftTakeoffX < PLANE_SIZE_PX ? landing.x - DEFAULT_TAKEOFF_OFFSET.x : leftTakeoffX,
    y: landing.y + DEFAULT_TAKEOFF_OFFSET.y,
  };
}

function roundPx(value: number) {
  return Math.round(value * 100) / 100;
}

// Samples a quadratic Bézier whose control point sits off the straight line on the lower side,
// so the plane climbs into the target; each sample is rotated to the path's tangent.
function arcTransforms(takeoff: Point, landing: Point): [string, ...string[]] {
  const dx = landing.x - takeoff.x;
  const dy = landing.y - takeoff.y;
  const distance = Math.hypot(dx, dy) || 1;
  const flip = dx / distance < 0 ? -1 : 1;
  const normal = { x: (-dy / distance) * flip, y: (dx / distance) * flip };
  const control = {
    x: (takeoff.x + landing.x) / 2 + normal.x * distance * ARC_BOW,
    y: (takeoff.y + landing.y) / 2 + normal.y * distance * ARC_BOW,
  };
  const halfPlane = PLANE_SIZE_PX / 2;

  const transformAt = (t: number) => {
    const u = 1 - t;
    const x = u * u * takeoff.x + 2 * u * t * control.x + t * t * landing.x;
    const y = u * u * takeoff.y + 2 * u * t * control.y + t * t * landing.y;
    const tangentX = 2 * u * (control.x - takeoff.x) + 2 * t * (landing.x - control.x);
    const tangentY = 2 * u * (control.y - takeoff.y) + 2 * t * (landing.y - control.y);
    const heading = (Math.atan2(tangentY, tangentX) * 180) / Math.PI - PLANE_GLYPH_HEADING_DEG;
    return `translate(${roundPx(x - halfPlane)}px, ${roundPx(y - halfPlane)}px) rotate(${roundPx(heading)}deg)`;
  };

  return [
    transformAt(0),
    ...Array.from({ length: ARC_SAMPLES }, (_, sample) => transformAt((sample + 1) / ARC_SAMPLES)),
  ];
}

function createPlaneGlyph(initialTransform: string): HTMLElement {
  const plane = document.createElement("span");
  plane.setAttribute("aria-hidden", "true");
  plane.setAttribute("data-plane-arrival-glyph", "");
  Object.assign(plane.style, {
    position: "fixed",
    left: "0px",
    top: "0px",
    width: `${PLANE_SIZE_PX}px`,
    height: `${PLANE_SIZE_PX}px`,
    pointerEvents: "none",
    zIndex: PLANE_Z_INDEX,
    color: "var(--color-live)",
    transform: initialTransform,
    willChange: "transform, opacity",
  });

  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("viewBox", PLANE_GLYPH_VIEWBOX);
  svg.setAttribute("width", "100%");
  svg.setAttribute("height", "100%");
  svg.setAttribute("fill", "currentColor");
  const path = document.createElementNS(SVG_NAMESPACE, "path");
  path.setAttribute("d", PLANE_GLYPH_PATH);
  svg.appendChild(path);
  plane.appendChild(svg);
  return plane;
}

function flyPlane(target: HTMLElement, from: DOMRect | undefined) {
  const landing = perchOn(target.getBoundingClientRect());
  const transforms = arcTransforms(from ? centerOf(from) : defaultTakeoff(landing), landing);
  const plane = createPlaneGlyph(transforms[0]);
  document.body.appendChild(plane);

  const removalDeadline = window.setTimeout(() => plane.remove(), PLANE_REMOVAL_DEADLINE_MS);
  const removePlane = () => {
    window.clearTimeout(removalDeadline);
    plane.remove();
  };

  try {
    animate(plane, { transform: transforms }, { duration: FLIGHT_SECONDS, ease: EXPONENTIAL_EASE_OUT })
      .finished.then(
        () =>
          animate(plane, { opacity: [1, 0] }, { duration: LANDING_FADE_SECONDS, ease: EXPONENTIAL_EASE_OUT })
            .finished,
      )
      .then(removePlane, removePlane);
  } catch (error) {
    removePlane();
    throw error;
  }
}

interface ActiveHighlight {
  timer: number;
  restore: () => void;
}

const activeHighlights = new WeakMap<HTMLElement, ActiveHighlight>();

function captureOutline(target: HTMLElement) {
  const { outlineWidth, outlineStyle, outlineColor, outlineOffset } = target.style;
  return () => {
    Object.assign(target.style, { outlineWidth, outlineStyle, outlineColor, outlineOffset });
    target.removeAttribute("data-plane-arrival");
  };
}

// An overlapping arrival extends the highlight but keeps the outline captured before the first one.
function highlightArrival(target: HTMLElement) {
  const active = activeHighlights.get(target);
  if (active) window.clearTimeout(active.timer);
  const restore = active?.restore ?? captureOutline(target);

  Object.assign(target.style, {
    outlineWidth: "2px",
    outlineStyle: "solid",
    outlineColor: "var(--color-live)",
    outlineOffset: "2px",
  });
  target.setAttribute("data-plane-arrival", "highlight");

  const timer = window.setTimeout(() => {
    activeHighlights.delete(target);
    restore();
  }, REDUCED_MOTION_HIGHLIGHT_MS);
  activeHighlights.set(target, { timer, restore });
}

export function playPlaneArrival(target: HTMLElement, options: PlaneArrivalOptions = {}): void {
  try {
    if (!target?.isConnected) return;
    if (prefersReducedMotion()) {
      highlightArrival(target);
    } else {
      flyPlane(target, options.from);
    }
  } catch {
    // The arrival decorates an action that already succeeded; it must never break that action.
  }
}
