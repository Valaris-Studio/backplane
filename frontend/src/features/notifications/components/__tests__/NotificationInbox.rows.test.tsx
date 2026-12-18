// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, stubReducedMotion, within } from "@/test/test-utils";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import type { NotificationRead } from "../../api/notifications-api";
import { NotificationInbox } from "../NotificationInbox";

const staggerChildren = vi.fn();
vi.mock("@/lib/animations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/animations")>()),
  staggerChildren: (...args: unknown[]) => staggerChildren(...args),
}));

let pages: NotificationRead[][] = [];
const refetch = vi.fn();
let inboxState = { isLoading: false, isError: false, isFetching: false };
vi.mock("../../api/use-notifications", () => ({
  useNotificationInbox: () => ({
    data: inboxState.isLoading || inboxState.isError ? undefined : { pages },
    ...inboxState,
    refetch,
    hasNextPage: false,
    fetchNextPage: vi.fn(),
    isFetchingNextPage: false,
  }),
  useUnreadCount: () => ({ data: 1 }),
  useMarkRead: () => ({ mutate: vi.fn() }),
  useMarkAllRead: () => ({ mutate: vi.fn(), isPending: false }),
}));

function notification(id: string, readAt: string | null): NotificationRead {
  return {
    id,
    category: "card_assigned",
    params: { actor_name: "Ana Ruiz", card_title: `Card ${id}` },
    link: null,
    entity_type: "card",
    entity_id: id,
    is_agent_actor: false,
    read_at: readAt,
    created_at: "2026-12-11T10:00:00Z",
  } as unknown as NotificationRead;
}

afterEach(() => stubReducedMotion(false));

beforeEach(() => {
  // The sheet settles open at once under reduced motion; the rows are what is under test.
  stubReducedMotion(true);
  staggerChildren.mockClear();
  refetch.mockClear();
  inboxState = { isLoading: false, isError: false, isFetching: false };
  pages = [[notification("unread", null), notification("read", "2026-12-11T11:00:00Z")]];
});

describe("the notifications panel's states", () => {
  it("holds still rows while loading, in a busy region that says what is loading", () => {
    inboxState = { isLoading: true, isError: false, isFetching: true };
    renderWithProviders(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);
    const dialog = screen.getByRole("dialog", { name: "Notifications" });

    expect(dialog.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(within(dialog).getByRole("status")).toBeInTheDocument();
  });

  it("says the list did not load and offers to try again, instead of claiming it is empty", async () => {
    inboxState = { isLoading: false, isError: true, isFetching: false };
    renderWithProviders(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);
    const alert = screen.getByRole("alert");

    expect(within(alert).getByRole("heading", { name: "Notifications didn't load" })).toBeVisible();
    expect(screen.queryByText("You're all caught up")).toBeNull();
    within(alert).getByRole("button", { name: "Try again" }).click();
    expect(refetch).toHaveBeenCalled();
  });

  it("keeps the header's top right corner clear for the sheet's close", () => {
    renderWithProviders(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);
    const markAll = screen.getByRole("button", { name: /mark all/i });

    expect(markAll.closest("[data-sheet-header]")).not.toBeNull();
  });
});

describe("the notifications panel", () => {
  it("lists notifications without an entrance, not even when new ones arrive", () => {
    stubReducedMotion(false);
    const { rerender } = renderWithProviders(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);
    pages = [[notification("newer", null), ...pages[0]!]];
    rerender(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);

    expect(staggerChildren).not.toHaveBeenCalled();
  });

  it("marks unread by weight and a word, keeps read rows readable, and keeps every action visible", () => {
    renderWithProviders(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);
    const rows = screen.getAllByRole("listitem");

    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Unread")).toHaveClass("sr-only");
    expect(rows[1]!.className).not.toMatch(/\bopacity-/);
    expect(within(rows[0]!).getByRole("button", { name: /^Mark read/ }).className).not.toMatch(/\bopacity-0\b/);
  });

  it("says when with the product's one form, keeping the exact moment for hover and screen readers", () => {
    renderWithProviders(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);
    const time = screen.getAllByRole("listitem")[0]!.querySelector("time")!;

    expect(time).toHaveAttribute("dateTime", "2026-12-11T10:00:00Z");
    expect(time.querySelector("[aria-hidden='true']")).toHaveTextContent(formatWhen("2026-12-11T10:00:00Z"));
    expect(time.querySelector(".sr-only")).toHaveTextContent(formatExactDateTime("2026-12-11T10:00:00Z"));
    expect(time).toHaveAttribute("title", formatExactDateTime("2026-12-11T10:00:00Z"));
  });

  it("chooses its scope with tabs that read by weight and a boundary", () => {
    renderWithProviders(<NotificationInbox open onOpenChange={vi.fn()} currentSlug="ws1" />);
    const selected = screen.getByRole("tab", { name: "This workspace" });

    expect(selected).toHaveAttribute("aria-selected", "true");
    expect(selected).toHaveClass("font-bold");
  });
});
