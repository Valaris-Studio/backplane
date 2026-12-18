// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import { PreferenceGrid } from "../PreferenceGrid";

const EFFECTIVE = { mention: { in_app: true }, card_created: { in_app: false } };

describe("PreferenceGrid", () => {
  it("names each switch by its category and channel, joined in words, never by a dash", () => {
    renderWithProviders(<PreferenceGrid effective={EFFECTIVE} channels={["in_app"]} onToggle={() => {}} />);

    const mentions = screen.getByRole("button", { name: "Mentions, In-app" });
    expect(mentions).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "New cards created, In-app" })).toHaveAttribute("aria-pressed", "false");
    const switches = screen.getAllByRole("button").filter((button) => button.hasAttribute("aria-pressed"));
    expect(switches.length).toBeGreaterThan(0);
    for (const toggle of switches) {
      expect(toggle.getAttribute("aria-label")).not.toMatch(/—/);
    }
  });

  it("writes the flipped value for the category and channel pressed", async () => {
    const onToggle = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<PreferenceGrid effective={EFFECTIVE} channels={["in_app"]} onToggle={onToggle} />);

    await user.click(screen.getByRole("button", { name: "Mentions, In-app" }));

    expect(onToggle).toHaveBeenCalledWith("mention", "in_app", false);
  });

  it("stops accepting input while the workspace is muted", () => {
    renderWithProviders(
      <PreferenceGrid effective={EFFECTIVE} channels={["in_app"]} onToggle={() => {}} disabled />,
    );

    expect(screen.getByRole("button", { name: "Mentions, In-app" })).toBeDisabled();
  });

  it("is a table with its column headers", () => {
    renderWithProviders(<PreferenceGrid effective={EFFECTIVE} channels={["in_app"]} onToggle={() => {}} />);

    expect(screen.getByRole("columnheader", { name: "Category" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "In-app" })).toBeInTheDocument();
  });
});
