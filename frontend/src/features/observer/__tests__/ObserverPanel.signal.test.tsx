// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { MemoryRouter } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import i18n from "@/i18n/config";
import { formatWhen } from "@/lib/format";
import { stubReducedMotion } from "@/test/test-utils";
import type { WebSocketEvent } from "@/lib/websocket";

let deliver: ((event: WebSocketEvent) => void) | null = null;

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocketEvent: (_pattern: string, callback: (event: WebSocketEvent) => void) => {
    deliver = callback;
  },
  useWebSocket: () => ({ status: "connected" as const, subscribe: () => () => {} }),
}));

vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({ isAdmin: true, role: "admin", isLoading: false, isError: false }),
}));

import { ObserverPanel } from "../components/ObserverPanel";

function event(type: string, index: number): WebSocketEvent {
  return { event: type, timestamp: new Date().toISOString(), event_id: `${type}-${index}`, payload: { index } };
}

function renderPanel() {
  return render(
    <MemoryRouter>
      <I18nextProvider i18n={i18n}>
        <ObserverPanel slug="ws" />
      </I18nextProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => stubReducedMotion(true));
afterEach(() => stubReducedMotion(false));

describe("the observer control", () => {
  it("names itself in words and shows unseen events as a figure, not a pill", () => {
    renderPanel();
    act(() => deliver?.(event("card.created", 1)));
    const trigger = screen.getByTestId("observer-trigger");

    expect(within(trigger).getByText("Observer")).toBeInTheDocument();
    expect(screen.getByTestId("observer-unread-badge")).toHaveClass("font-data");
    expect(screen.getByTestId("observer-unread-badge").className).not.toMatch(/\brounded-full\b/);
  });

  it("filters by namespace with chips that read by weight and a boundary, in sentence case", () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("observer-trigger"));
    const all = screen.getAllByRole("button", { name: "All" }).find((button) => button.hasAttribute("aria-pressed"))!;

    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(all).toHaveClass("font-bold");
    expect(all.className).not.toMatch(/\buppercase\b|\bbg-primary/);
  });

  it("keeps every word at the 12px floor", () => {
    renderPanel();
    act(() => deliver?.(event("card.created", 1)));
    fireEvent.click(screen.getByTestId("observer-trigger"));

    const belowFloor = [...document.body.querySelectorAll("[class]")].filter((node) =>
      /text-\[0\.(6|65|7)\d*rem\]/.test(node.getAttribute("class") ?? ""),
    );
    expect(belowFloor).toEqual([]);
  });
});

describe("the observer sheet", () => {
  it("is named by its own heading, which is a heading and not inside a control (F16)", () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("observer-trigger"));
    const sheet = screen.getByRole("dialog", { name: "Observer" });
    const heading = within(sheet).getByRole("heading", { level: 2, name: "Observer" });

    expect(sheet.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(sheet).not.toHaveAttribute("aria-label");
    expect(heading.closest("button, [role='button']")).toBeNull();
  });

  it("keeps Pause and Clear as the controls themselves, each a 44px touch target clear of the close (F16, e2e F3)", () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("observer-trigger"));
    const sheet = screen.getByRole("dialog", { name: "Observer" });
    const pause = within(sheet).getByRole("button", { name: "Pause" });
    const clear = within(sheet).getByRole("button", { name: "Clear" });

    for (const control of [pause, clear]) {
      expect(control.parentElement!.closest("[role='button']")).toBeNull();
      expect(control).toHaveClass("pointer-coarse:min-h-[44px]");
    }
    expect(clear).toHaveClass("pointer-coarse:min-w-[44px]");
    // The sheet keeps its close's corner clear for a header that is its direct child.
    expect(pause.closest("header")!.parentElement).toBe(sheet);
  });

  it("keeps the stored history link on the panel, where the keyboard reaches it", async () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("observer-trigger"));
    const sheet = screen.getByRole("dialog", { name: "Observer" });
    const link = within(sheet).getByRole("link", { name: "Stored history" });
    const user = userEvent.setup();

    expect(link).toHaveAttribute("href", "/ws/history");
    within(sheet).getByRole("button", { name: "Pause" }).focus();
    for (let stop = 0; stop < 20 && document.activeElement !== link; stop += 1) await user.tab();
    expect(link).toHaveFocus();
  });

  it("says nothing has arrived in the product's one empty shape, under the sheet's heading", () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("observer-trigger"));
    const list = screen.getByTestId("observer-event-list");

    expect(within(list).getByRole("heading", { level: 3, name: "No events yet" })).toBeInTheDocument();
    expect(within(list).queryByRole("listitem")).toBeNull();
  });

  it("offers a way out when the filters hide every event, in the same shape", () => {
    renderPanel();
    act(() => deliver?.(event("card.created", 1)));
    fireEvent.click(screen.getByTestId("observer-trigger"));
    fireEvent.change(screen.getByTestId("observer-search"), { target: { value: "nothing-matches" } });
    const list = screen.getByTestId("observer-event-list");

    expect(within(list).getByRole("heading", { level: 3, name: "No events match the current filter" })).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: "Clear filters" }));
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  });

  // A live log (ENCARGO section 27's exception): under a minute it counts seconds, as the base did;
  // past that it says when in the product's form. The exact second stays on hover and for assistive tech.
  it.each([
    [2_000, () => "just now"],
    [12_000, () => "12s ago"],
    [180_000, (at: string) => formatWhen(at)],
  ])("says an event %ims old arrived to the second while under a minute", (age, expected) => {
    renderPanel();
    const arrived = { ...event("card.created", 1), timestamp: new Date(Date.now() - age).toISOString() };
    act(() => deliver?.(arrived));
    fireEvent.click(screen.getByTestId("observer-trigger"));
    const row = within(screen.getByTestId("observer-event-list")).getByRole("listitem");
    const time = row.querySelector("time")!;

    expect(time).toHaveAttribute("dateTime", arrived.timestamp);
    expect(time.getAttribute("title")).toMatch(/\d{4}.*\d{1,2}:\d{2}:\d{2}/);
    expect(time.querySelector(".sr-only")).toHaveTextContent(time.getAttribute("title")!);
    expect(time.querySelector("[aria-hidden='true']")).toHaveTextContent(expected(arrived.timestamp));
  });

  it("dates the capture's start exactly", () => {
    renderPanel();
    fireEvent.click(screen.getByTestId("observer-trigger"));
    const diagnostics = screen.getByRole("group", { name: /diagnostics/i });

    expect(diagnostics).toHaveTextContent(/since \S+ \d{1,2}, \d{4}/);
  });
});
