// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { AlertThresholdList } from "../AlertThresholdList";
import type { AlertThreshold } from "../../api/alerts";

const SLUG = "test-workspace";
const URL = `/api/workspaces/${SLUG}/alerts/thresholds`;

function threshold(over: Partial<AlertThreshold>): AlertThreshold {
  return {
    id: "t-1",
    workspace_id: "ws-1",
    board_id: null,
    name: "Queue backlog",
    metric: "stale_card_count",
    operator: "gt",
    value: 10,
    is_active: true,
    created_by_id: "u-1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    ...over,
  };
}

describe("AlertThresholdList rows", () => {
  it("lists thresholds as rows with their state as a lamp and a word", async () => {
    server.use(
      http.get(URL, () =>
        HttpResponse.json([
          threshold({}),
          threshold({ id: "t-2", name: "Spend cap", metric: "cost_usd_7d", is_active: false }),
        ]),
      ),
    );
    renderWithProviders(<AlertThresholdList slug={SLUG} />);

    const list = await screen.findByRole("list", { name: "Configured thresholds" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Active").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "live",
    );
    expect(within(rows[1]!).getByText("Inactive").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "idle",
    );
    expect(rows[0]).toHaveTextContent("Stale cards");
    expect(rows[0]).toHaveTextContent("10");
  });

  it("names every row action after its threshold", async () => {
    server.use(http.get(URL, () => HttpResponse.json([threshold({})])));
    renderWithProviders(<AlertThresholdList slug={SLUG} />);

    expect(await screen.findByRole("button", { name: "Disable Queue backlog" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Delete alert threshold Queue backlog" }),
    ).toBeInTheDocument();
  });

  it("names a failed load instead of claiming there are no thresholds", async () => {
    server.use(http.get(URL, () => HttpResponse.json({ detail: "boom" }, { status: 500 })));
    renderWithProviders(<AlertThresholdList slug={SLUG} />);

    const alert = await screen.findByRole("alert");
    expect(
      within(alert).getByRole("heading", { name: "Could not load the alert thresholds" }),
    ).toBeInTheDocument();
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText(/no alert thresholds/i)).not.toBeInTheDocument();
  });

  it("names the create dialog's metric picker with its label and the metric it shows", async () => {
    server.use(http.get(URL, () => HttpResponse.json([threshold({})])));
    const user = userEvent.setup();
    renderWithProviders(<AlertThresholdList slug={SLUG} />);

    await screen.findByText("Queue backlog");
    await user.click(screen.getAllByRole("button", { name: "Create alert" })[0]!);
    const dialog = await screen.findByRole("dialog");
    const metric = within(dialog).getByRole("button", { name: /^Metric/ });
    await user.click(metric);
    await user.click(await screen.findByRole("option", { name: "Stale cards" }));

    expect(metric).toHaveAccessibleName("Metric Stale cards");
  });

  it("says there are no thresholds with a heading, one sentence and Create alert", async () => {
    server.use(http.get(URL, () => HttpResponse.json([])));
    renderWithProviders(<AlertThresholdList slug={SLUG} />);

    const heading = await screen.findByRole("heading", { name: "No alert thresholds configured yet" });
    const state = heading.closest("section")!;
    expect(within(state).getByText(/crosses the value you set/i)).toBeInTheDocument();
    expect(within(state).getByRole("button", { name: "Create alert" })).toBeInTheDocument();
  });
});
