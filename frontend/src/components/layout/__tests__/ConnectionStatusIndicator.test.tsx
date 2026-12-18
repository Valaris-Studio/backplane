// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";

const mockStatus = vi.hoisted(() => ({ current: "connected" as string }));

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({
    status: mockStatus.current,
    subscribe: () => () => {},
  }),
}));

import { ConnectionStatusIndicator } from "../ConnectionStatusIndicator";

describe("ConnectionStatusIndicator", () => {
  beforeEach(() => {
    mockStatus.current = "connected";
  });

  // State is a lamp shape plus a word, never a colored dot alone; nothing
  // pulses, because nothing in the chrome moves on its own.
  it("shows the live lamp and the word when connected", () => {
    mockStatus.current = "connected";
    renderWithProviders(<ConnectionStatusIndicator />);
    const status = screen.getByTestId("connection-status");
    expect(status).toHaveAttribute("data-status", "connected");
    expect(status).toHaveTextContent("Live");
    expect(status.querySelector('[data-lamp="live"]')).not.toBeNull();
    expect(status.innerHTML).not.toMatch(/animate-/);
  });

  it.each(["connecting", "reconnecting"])("shows a hollow lamp and says it is connecting while %s", (state) => {
    mockStatus.current = state;
    renderWithProviders(<ConnectionStatusIndicator />);
    const status = screen.getByTestId("connection-status");
    expect(status).toHaveAttribute("data-status", "connecting");
    expect(status).toHaveTextContent("Connecting");
    expect(status.querySelector('[data-lamp="idle"]')).not.toBeNull();
    expect(status.innerHTML).not.toMatch(/animate-/);
  });

  it("shows the failure lamp and says it is offline when disconnected", () => {
    mockStatus.current = "disconnected";
    renderWithProviders(<ConnectionStatusIndicator />);
    const status = screen.getByTestId("connection-status");
    expect(status).toHaveAttribute("data-status", "disconnected");
    expect(status).toHaveTextContent("Offline");
    expect(status.querySelector('[data-lamp="failure"]')).not.toBeNull();
  });

  // One Tab stop that reads the visible word first, then the full status
  // (ruling 29.2, corrected). Where the state has details to open it is a
  // control and says so; where the tip is text only it has no role.
  it.each([false, true])("is a button that opens the details while offline, named by its words (compact: %s)", async (compact) => {
    mockStatus.current = "disconnected";
    const user = userEvent.setup();
    renderWithProviders(<ConnectionStatusIndicator compact={compact} />);
    const trigger = screen.getByRole("button", { name: "Offline, Live updates disconnected" });
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toContainElement(screen.getByTestId("connection-status"));
    expect(trigger.querySelector("button, a, [tabindex]")).toBeNull();
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.tab();
    expect(trigger).not.toContainElement(document.activeElement as HTMLElement);
  });

  it.each([false, true])("is one stop with no role while live, whose tip is text only (compact: %s)", async (compact) => {
    mockStatus.current = "connected";
    const user = userEvent.setup();
    renderWithProviders(<ConnectionStatusIndicator compact={compact} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    await user.tab();
    const stop = document.activeElement as HTMLElement;
    expect(stop).toContainElement(screen.getByTestId("connection-status"));
    expect(stop).not.toHaveAttribute("role");
    expect(stop).toHaveTextContent(/^Live, Live updates connected$/);
    await user.tab();
    expect(stop).not.toContainElement(document.activeElement as HTMLElement);
  });

  it("shows the disconnected summary in the hover tooltip on focus", async () => {
    mockStatus.current = "disconnected";
    const user = userEvent.setup();
    renderWithProviders(<ConnectionStatusIndicator />);

    await user.tab();
    const tooltip = await screen.findByRole("tooltip");
    // RichTooltip summary for chrome.connectionStatus.disconnected
    expect(tooltip).toHaveTextContent(/no live websocket connection/i);
  });

  it("reveals the 'events are stale' warning callout in the expanded panel", async () => {
    // Regression: red-state content lives in a warn callout so operators see
    // the honest note about HTTP-poll fallbacks still refreshing a few hooks.
    // That content lives in the panel, not the hover summary — click the
    // trigger to open the modal.
    mockStatus.current = "disconnected";
    const user = userEvent.setup();
    renderWithProviders(<ConnectionStatusIndicator />);

    // Enter on the indicator's one stop opens the details.
    await user.tab();
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/live events are stale/i);
    expect(dialog).toHaveTextContent(/http-poll fallbacks/i);
  });

  it("shows the connected summary for the green state", async () => {
    mockStatus.current = "connected";
    const user = userEvent.setup();
    renderWithProviders(<ConnectionStatusIndicator />);
    await user.tab();
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent(/the websocket is connected/i);
    expect(tooltip).toHaveTextContent(/subscription acceptance and delivery coverage are separate/i);
  });
});
