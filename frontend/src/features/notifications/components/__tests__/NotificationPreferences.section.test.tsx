// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { NotificationPreferences } from "../NotificationPreferences";

function stubPreferences({ muted }: { muted: boolean }) {
  server.use(
    http.get("/api/notifications/preferences", () =>
      HttpResponse.json({ relevance_scope: "watching", category_overrides: {}, muted, effective: {} }),
    ),
    http.get("/api/notifications/channels", () => HttpResponse.json({ channels: ["in_app"] })),
  );
}

// Notification preferences are one section of the settings page: a heading on
// a rule and its sentence, then the controls, with no box around them.
describe("NotificationPreferences as a settings section", () => {
  it("is a region titled by a level-two heading, with its description", async () => {
    stubPreferences({ muted: false });
    renderWithProviders(<NotificationPreferences slug="acme" />);

    const region = screen.getByRole("region", { name: "Notification preferences" });
    expect(within(region).getByRole("heading", { level: 2, name: "Notification preferences" })).toBeInTheDocument();
    expect(within(region).getByText(/Choose what reaches you in this workspace, and how\./)).toBeInTheDocument();
    expect(await within(region).findByRole("button", { name: "Mute this workspace" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("says a muted workspace is muted in words beside the pressed control", async () => {
    stubPreferences({ muted: true });
    renderWithProviders(<NotificationPreferences slug="acme" />);

    const toggle = await screen.findByRole("button", { name: "Mute this workspace" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Notifications are muted for this workspace.")).toBeInTheDocument();
    expect(toggle.className).not.toMatch(/bg-destructive|text-destructive-foreground/);
  });
});
