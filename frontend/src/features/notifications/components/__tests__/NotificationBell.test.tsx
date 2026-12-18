// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { NotificationBell } from "../NotificationBell";

vi.mock("../NotificationInbox", () => ({
  __esModule: true,
  NotificationInbox: () => null,
}));

const unreadCountMock = vi.fn();
vi.mock("../../api/use-notifications", () => ({
  __esModule: true,
  useUnreadCount: (slug?: string) => unreadCountMock(slug),
  useNotificationLiveSync: vi.fn(),
}));

describe("NotificationBell, as a figure beside the bell", () => {
  it("shows the unread count as a figure in the data face, not a coloured pill", () => {
    unreadCountMock.mockReturnValue({ data: 3 });
    renderWithProviders(<NotificationBell slug="ws1" />);
    const bell = screen.getByRole("button", { name: "Notifications, 3 unread" });

    expect(within(bell).getByText("3")).toHaveClass("font-data");
    expect(bell.querySelector(".rounded-full, .bg-primary")).toBeNull();
  });

  it("caps a large count and shows nothing when all is read", () => {
    unreadCountMock.mockReturnValue({ data: 140 });
    const { rerender } = renderWithProviders(<NotificationBell slug="ws1" />);
    expect(screen.getByText("99+")).toBeInTheDocument();

    unreadCountMock.mockReturnValue({ data: 0 });
    rerender(<NotificationBell slug="ws1" />);
    expect(screen.queryByText(/^[0-9]+\+?$/)).toBeNull();
    expect(screen.getByRole("button", { name: "Notifications, 0 unread" })).toBeInTheDocument();
  });

  it("changes its figure and its accessible name when a notification arrives, and only those", () => {
    unreadCountMock.mockReturnValue({ data: 1 });
    const { rerender } = renderWithProviders(<NotificationBell slug="ws1" />);
    unreadCountMock.mockReturnValue({ data: 4 });
    rerender(<NotificationBell slug="ws1" />);

    const bell = screen.getByRole("button", { name: "Notifications, 4 unread" });
    const figure = within(bell).getByText("4");
    expect(within(bell).queryByText("1")).toBeNull();
    // An arrival never animates: nothing writes an inline transform or opacity on the bell or its figure.
    expect(bell).not.toHaveAttribute("style");
    expect(figure).not.toHaveAttribute("style");
  });
});
