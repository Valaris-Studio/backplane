// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import { NotificationItem } from "../NotificationItem";
import type { NotificationRead } from "../../api/notifications-api";

// The inbox row for an MCP update reads as a sentence about the key and opens
// the person's API keys, whatever link shape the backend stored.

function makeNotification(link: NotificationRead["link"]): NotificationRead {
  return {
    id: "n1",
    recipient_user_id: "u1",
    workspace_id: "w1",
    board_id: null,
    category: "mcp_update_available",
    actor_id: null,
    is_agent_actor: false,
    entity_type: "api_key",
    entity_id: "key-1",
    params: { key_name: "Laptop", running_version: "0.10.5", recommended_version: "0.10.6" },
    link,
    read_at: null,
    created_at: new Date().toISOString(),
  };
}

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderItem(notification: NotificationRead, slug?: string) {
  const onNavigate = vi.fn();
  const onMarkRead = vi.fn();
  renderWithProviders(
    <>
      <NotificationItem
        notification={notification}
        slug={slug}
        onMarkRead={onMarkRead}
        onNavigate={onNavigate}
      />
      <LocationProbe />
    </>,
    { routerProps: { initialEntries: ["/inbox"] } },
  );
  return { onNavigate, onMarkRead };
}

describe("NotificationItem for an MCP update", () => {
  it("shows the key and versions and opens the API keys", async () => {
    const { onMarkRead, onNavigate } = renderItem(
      makeNotification({ kind: "settings_api_keys", workspace_slug: "acme" }),
    );

    expect(screen.getByText("MCP server update")).toBeInTheDocument();
    expect(
      screen.getByText("Backplane recommends 0.10.6. The key 'Laptop' uses 0.10.5."),
    ).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole("link", { name: /^open$/i }));

    expect(screen.getByTestId("location")).toHaveTextContent("/acme?account=api-keys");
    expect(onMarkRead).toHaveBeenCalledWith("n1");
    expect(onNavigate).toHaveBeenCalled();
  });

  it("opens the API keys even when the stored link is a plain workspace link", async () => {
    renderItem(makeNotification({ kind: "workspace", workspace_slug: "acme" }));

    await userEvent.setup().click(screen.getByRole("button", { name: /^MCP server update/ }));

    expect(screen.getByTestId("location")).toHaveTextContent("/acme?account=api-keys");
  });

  it("uses the inbox's workspace when the row has no link", () => {
    renderItem(makeNotification(null), "acme");

    expect(screen.getByRole("link", { name: /^open$/i })).toHaveAttribute(
      "href",
      "/acme?account=api-keys",
    );
  });
});
