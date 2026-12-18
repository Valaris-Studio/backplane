// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";

vi.mock("@/features/workspaces/api/use-workspaces", () => ({
  useDeleteWorkspace: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { DangerZoneSection } from "../DangerZoneSection";

// The danger zone is one more section of the settings page: a heading on a
// rule, its sentence, and the one red control. No box frames it.
describe("DangerZoneSection as a settings section", () => {
  it("is a region titled by a level-two heading", () => {
    renderWithProviders(<DangerZoneSection slug="acme" />);

    const region = screen.getByRole("region", { name: "Danger zone" });
    expect(within(region).getByRole("heading", { level: 2, name: "Danger zone" })).toBeInTheDocument();
    expect(
      within(region).getByText(
        "Permanently delete this workspace and everything in it. This cannot be undone.",
      ),
    ).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: /delete workspace/i })).toBeInTheDocument();
  });

  it("keeps the colour on the destructive button, not on the heading", () => {
    renderWithProviders(<DangerZoneSection slug="acme" />);

    const heading = screen.getByRole("heading", { level: 2, name: "Danger zone" });
    expect(heading.className).not.toMatch(/destructive|failure/);
  });
});
