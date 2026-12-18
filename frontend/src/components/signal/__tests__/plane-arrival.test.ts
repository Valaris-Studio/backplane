// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubReducedMotion } from "@/test/test-utils";

interface FakeFlight {
  finished: Promise<void>;
  settle: () => void;
  fail: (reason: unknown) => void;
}

const flights: FakeFlight[] = [];
const animateMock = vi.fn((..._args: unknown[]) => {
  let settle = () => {};
  let fail: (reason: unknown) => void = () => {};
  const finished = new Promise<void>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  const flight = { finished, settle, fail };
  flights.push(flight);
  return { finished, stop: vi.fn(), cancel: vi.fn() };
});

vi.mock("motion/mini", () => ({ animate: (...args: unknown[]) => animateMock(...args) }));

import { playPlaneArrival } from "@/components/signal";

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left, top, width, height, x: left, y: top, right: left + width, bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

function attachedTarget(bounds = rect(400, 100, 40, 20)) {
  const target = document.createElement("span");
  target.getBoundingClientRect = () => bounds;
  document.body.appendChild(target);
  return target;
}

function defined<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} is missing`);
  return value;
}

function flightPath() {
  const [element, keyframes] = defined(animateMock.mock.calls[0], "flight") as [HTMLElement, { transform: string[] }];
  const points = keyframes.transform.map(translateOf);
  return {
    element,
    points,
    takeoff: defined(points[0], "takeoff"),
    landing: defined(points[points.length - 1], "landing"),
  };
}

function flight(index: number) {
  return defined(flights[index], `flight ${index}`);
}

function planes() {
  return document.querySelectorAll("[data-plane-arrival-glyph]");
}

function translateOf(transform: string) {
  const match = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(transform);
  if (!match) throw new Error(`no translate in ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

async function flushMicrotasks() {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
}

beforeEach(() => {
  animateMock.mockClear();
  flights.length = 0;
});

afterEach(() => {
  stubReducedMotion(false);
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("playPlaneArrival", () => {
  it("flies a decorative plane glyph from the given rect and perches it on the top edge of the target", () => {
    const target = attachedTarget(rect(400, 100, 40, 20));

    playPlaneArrival(target, { from: rect(100, 300, 20, 20) });

    const plane = defined(planes()[0] as HTMLElement | undefined, "plane");
    expect(plane).toHaveAttribute("aria-hidden", "true");
    expect(plane.querySelector("svg path")).not.toBeNull();

    const { element, takeoff, landing } = flightPath();
    expect(element).toBe(plane);
    const half = Number.parseFloat(plane.style.width) / 2;
    expect(takeoff.x + half).toBeCloseTo(110, 0);
    expect(takeoff.y + half).toBeCloseTo(310, 0);
    expect(landing.x + half).toBeCloseTo(420, 0);
    // Resting on the top edge, the plane touches the target without covering its words.
    expect(landing.y + 2 * half).toBeGreaterThan(100);
    expect(landing.y + 2 * half).toBeLessThanOrEqual(104);
  });

  it("travels a curved path, not a straight line", () => {
    const target = attachedTarget(rect(400, 100, 40, 20));

    playPlaneArrival(target, { from: rect(100, 300, 20, 20) });

    const { points, takeoff: first, landing: last } = flightPath();
    const middle = defined(points[Math.floor(points.length / 2)], "midpoint");
    const crossProduct =
      (last.x - first.x) * (middle.y - first.y) - (last.y - first.y) * (middle.x - first.x);
    expect(points.length).toBeGreaterThan(4);
    expect(Math.abs(crossProduct)).toBeGreaterThan(100);
  });

  it("lands in 240ms or less with an exponential ease-out", () => {
    playPlaneArrival(attachedTarget());

    const [, , options] = defined(animateMock.mock.calls[0], "flight") as [
      unknown,
      unknown,
      { duration: number; ease: number[] },
    ];
    expect(options.duration).toBeLessThanOrEqual(0.24);
    expect(options.duration).toBeGreaterThanOrEqual(0.12);
    expect(options.ease).toEqual([0.16, 1, 0.3, 1]);
  });

  it("takes off from near the target when no origin is given", () => {
    playPlaneArrival(attachedTarget(rect(400, 100, 40, 20)));

    const { takeoff, landing } = flightPath();
    const distance = Math.hypot(landing.x - takeoff.x, landing.y - takeoff.y);
    expect(distance).toBeGreaterThan(60);
    expect(distance).toBeLessThan(260);
  });

  it("removes the plane once it has landed", async () => {
    playPlaneArrival(attachedTarget());
    expect(planes()).toHaveLength(1);

    flight(0).settle();
    await flushMicrotasks();
    flight(1).settle();
    await flushMicrotasks();

    expect(planes()).toHaveLength(0);
  });

  it("removes the plane even when the animation never settles", () => {
    vi.useFakeTimers();
    playPlaneArrival(attachedTarget());
    expect(planes()).toHaveLength(1);

    vi.advanceTimersByTime(1500);

    expect(planes()).toHaveLength(0);
  });

  it("removes the plane when the animation is interrupted", async () => {
    playPlaneArrival(attachedTarget());

    flight(0).fail(new Error("cancelled"));
    await flushMicrotasks();

    expect(planes()).toHaveLength(0);
  });

  it("does nothing and does not throw when the target has left the DOM", () => {
    const detached = document.createElement("span");

    expect(() => playPlaneArrival(detached)).not.toThrow();
    expect(animateMock).not.toHaveBeenCalled();
    expect(planes()).toHaveLength(0);
  });

  it("does not throw when the animation cannot start", () => {
    animateMock.mockImplementationOnce(() => {
      throw new Error("Element.animate is not supported");
    });

    expect(() => playPlaneArrival(attachedTarget())).not.toThrow();
    expect(planes()).toHaveLength(0);
  });

  describe("under reduced motion", () => {
    beforeEach(() => {
      stubReducedMotion(true);
      vi.useFakeTimers();
    });

    it("moves nothing and highlights the target for one second", () => {
      const target = attachedTarget();

      playPlaneArrival(target, { from: rect(100, 300, 20, 20) });

      expect(animateMock).not.toHaveBeenCalled();
      expect(planes()).toHaveLength(0);
      expect(target).toHaveAttribute("data-plane-arrival", "highlight");
      expect(target.style.outlineStyle).toBe("solid");

      vi.advanceTimersByTime(999);
      expect(target).toHaveAttribute("data-plane-arrival", "highlight");

      vi.advanceTimersByTime(1);
      expect(target).not.toHaveAttribute("data-plane-arrival");
      expect(target.style.outlineStyle).toBe("");
    });

    it("restores the target's own outline afterwards, even when arrivals overlap", () => {
      const target = attachedTarget();
      target.style.outline = "1px dashed red";

      playPlaneArrival(target);
      vi.advanceTimersByTime(600);
      playPlaneArrival(target);
      vi.advanceTimersByTime(600);
      expect(target).toHaveAttribute("data-plane-arrival", "highlight");

      vi.advanceTimersByTime(400);
      expect(target).not.toHaveAttribute("data-plane-arrival");
      expect(target.style.outline).toBe("1px dashed red");
      expect(target.style.outlineOffset).toBe("");
    });

    it("does not throw when the target is removed during the highlight", () => {
      const target = attachedTarget();

      playPlaneArrival(target);
      target.remove();

      expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
    });
  });
});
