// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Pause } from "lucide-react";
import { Badge } from "../badge";

// A status is a word with its lamp, never a colour alone and never a pill:
// the state's ink, weight 600, the lamp shape before the word.
describe("Badge — a status is a word", () => {
  it.each([
    ["success", "done", "text-live"],
    ["warning", "waiting", "text-waiting"],
    ["destructive", "failure", "text-failure"],
  ] as const)("renders the %s variant as the %s lamp plus the word in its ink", (variant, lamp, ink) => {
    render(<Badge variant={variant}>state word</Badge>);
    const badge = screen.getByText("state word");

    expect(badge.querySelector(`[data-lamp="${lamp}"]`)).not.toBeNull();
    expect(badge.className).toContain(ink);
    expect(badge.className).toContain("font-semibold");
  });

  it.each(["default", "secondary", "outline", "info"] as const)(
    "keeps the %s variant a quiet word with no lamp",
    (variant) => {
      render(<Badge variant={variant}>quiet word</Badge>);
      expect(screen.getByText("quiet word").querySelector("[data-lamp]")).toBeNull();
    },
  );

  it("leaves the caller's own glyph alone instead of stacking a lamp on it", () => {
    render(
      <Badge variant="warning">
        <Pause data-testid="caller-glyph" />
        paused
      </Badge>,
    );
    const badge = screen.getByText("paused");

    expect(screen.getByTestId("caller-glyph")).toBeInTheDocument();
    expect(badge.querySelector("[data-lamp]")).toBeNull();
  });

  it("takes an explicit lamp, or none, when the variant's default does not fit", () => {
    const { rerender } = render(<Badge variant="success" lamp="live">running</Badge>);
    expect(screen.getByText("running").querySelector('[data-lamp="live"]')).not.toBeNull();

    rerender(<Badge variant="success" lamp={false}>running</Badge>);
    expect(screen.getByText("running").querySelector("[data-lamp]")).toBeNull();
  });

  it("is never a pill or an uppercase eyebrow", () => {
    render(<Badge variant="outline">backlog</Badge>);
    const badge = screen.getByText("backlog");

    expect(badge.className).not.toContain("rounded-full");
    expect(badge.className).not.toContain("uppercase");
  });

  it("draws at most a fine boundary on a neutral badge, and fills nothing", () => {
    render(<Badge variant="outline">neutral</Badge>);
    const badge = screen.getByText("neutral");

    expect(badge.className).toContain("border-border");
    expect(badge.className).not.toMatch(/\bbg-(?!transparent)/);
  });
});
