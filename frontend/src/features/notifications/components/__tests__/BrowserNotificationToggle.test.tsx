// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { BrowserNotificationsState } from "../../hooks/use-browser-notifications";

const browserState = vi.hoisted(() => ({
  current: {
    permission: "default",
    enabled: false,
    active: false,
    supported: true,
    setEnabled: async () => {},
  } as BrowserNotificationsState,
}));
vi.mock("../../hooks/use-browser-notifications", () => ({
  useBrowserNotifications: () => browserState.current,
}));

import { BrowserNotificationToggle } from "../BrowserNotificationToggle";

const BLOCKED_REASON =
  "You can't turn this on: your browser blocks notifications from this site. Allow them in your browser settings, then reload.";

function setBrowser(overrides: Partial<BrowserNotificationsState>) {
  browserState.current = { ...browserState.current, ...overrides };
}

beforeEach(() => {
  setBrowser({ permission: "default", enabled: false, supported: true });
});

// Each state is a lamp beside its words, so it never rests on colour alone.
describe("BrowserNotificationToggle", () => {
  it("says the browser blocks notifications, with the waiting lamp, and leaves the switch off", () => {
    setBrowser({ permission: "denied" });
    const { container } = renderWithProviders(<BrowserNotificationToggle />);

    expect(screen.getByText(BLOCKED_REASON)).toBeInTheDocument();
    expect(container.querySelector('[data-lamp="waiting"]')).not.toBeNull();
    expect(screen.getByRole("button", { name: "Browser notifications" })).toBeDisabled();
  });

  // Review F26: a disabled switch says in words, beside it and in its
  // description, why it cannot be turned on.
  it("gives the disabled switch the reason it is unavailable as its description", () => {
    setBrowser({ permission: "denied" });
    renderWithProviders(<BrowserNotificationToggle />);

    expect(
      screen.getByRole("button", { name: "Browser notifications" }),
    ).toHaveAccessibleDescription(BLOCKED_REASON);
  });

  it("describes an available switch by what it does", () => {
    renderWithProviders(<BrowserNotificationToggle />);

    expect(
      screen.getByRole("button", { name: "Browser notifications" }),
    ).toHaveAccessibleDescription(
      "Get an OS notification when something arrives while Backplane is in the background.",
    );
  });

  it("says when the browser cannot notify at all, beside a quiet lamp", () => {
    setBrowser({ supported: false, permission: "unsupported" });
    const { container } = renderWithProviders(<BrowserNotificationToggle />);

    expect(screen.getByText("This browser doesn't support notifications.")).toBeInTheDocument();
    expect(container.querySelector('[data-lamp="idle"]')).not.toBeNull();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows an opted-in device as pressed", () => {
    setBrowser({ permission: "granted", enabled: true });
    renderWithProviders(<BrowserNotificationToggle />);

    expect(screen.getByRole("button", { name: "Browser notifications" })).toHaveAttribute("aria-pressed", "true");
  });
});
