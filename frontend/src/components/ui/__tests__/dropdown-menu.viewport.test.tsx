// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../dropdown-menu";

// A menu always opens inside the window, 8px clear of its edges: the settings
// "…" menu once opened past the left edge at 390px, hiding "Copiar ID". jsdom
// performs no layout, so the trigger's rect and the menu's width are stubbed.

const VIEWPORT = 390;
const MENU_WIDTH = 220;

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
}

function stubTrigger(left: number, width = 32) {
  vi.spyOn(HTMLButtonElement.prototype, "getBoundingClientRect").mockReturnValue({
    left,
    right: left + width,
    top: 40,
    bottom: 72,
    width,
    height: 32,
    x: left,
    y: 40,
    toJSON: () => ({}),
  } as DOMRect);
}

function openMenu(align: "start" | "end") {
  render(
    <DropdownMenu>
      <DropdownMenuTrigger>More</DropdownMenuTrigger>
      <DropdownMenuContent align={align}>
        <DropdownMenuItem>Copy link</DropdownMenuItem>
        <DropdownMenuItem>Copy ID</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  return screen.getByRole("menu");
}

beforeEach(() => {
  setViewportWidth(VIEWPORT);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(MENU_WIDTH);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setViewportWidth(1024);
});

const leftOf = (menu: HTMLElement) => parseFloat(menu.style.left);

describe("DropdownMenuContent stays inside the viewport", () => {
  it("flips an end-aligned menu to start when it would open past the left edge", () => {
    stubTrigger(20);
    const menu = openMenu("end");

    expect(leftOf(menu)).toBe(20);
    expect(menu.style.right).toBe("");
  });

  it("flips a start-aligned menu to end when it would open past the right edge", () => {
    stubTrigger(330);
    const menu = openMenu("start");

    // Its right edge lines up with the trigger's (362) instead of running to 550.
    expect(leftOf(menu)).toBe(362 - MENU_WIDTH);
  });

  it("clamps to the 8px margin when neither alignment fits", () => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(360);
    stubTrigger(180);
    const menu = openMenu("end");

    expect(leftOf(menu)).toBeGreaterThanOrEqual(8);
    expect(leftOf(menu) + 360).toBeLessThanOrEqual(VIEWPORT - 8);
  });

  it("keeps the requested alignment when it fits", () => {
    stubTrigger(300);
    const menu = openMenu("end");

    expect(leftOf(menu)).toBe(332 - MENU_WIDTH);
  });

  it("never grows wider than the window", () => {
    stubTrigger(100);
    const menu = openMenu("start");

    expect(menu.style.maxWidth).toBe("calc(100vw - 16px)");
  });
});
